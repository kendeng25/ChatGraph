import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ReactFlow, { Background, Controls, MiniMap, ReactFlowProvider, applyNodeChanges } from "reactflow";
import { switchSegment } from "../../services/segmentApi.js";
import { fetchTreeGraph } from "../../services/treeApi.js";
import { applyTreeLayout } from "../../utils/treeLayout.js";
import { mapTreeDtoToFlow } from "../../utils/treeMapper.js";
import InteractiveNode from "./InteractiveNode.jsx";
import SegmentNode from "./SegmentNode.jsx";

import TreeToolbar from "./TreeToolbar.jsx";
import BranchActionButtons from "./BranchActionButtons.jsx";

const TREE_NODE_POSITIONS_KEY = "chattree:tree-node-positions:v2";
const INTERACTIVE_CENTER_OFFSET_X = 66;

function computeContextPredecessors(startNodeId, nodes, edges, { lastNMessages = 6, maxParentNodes = 2 } = {}) {
  const nodeIds = new Set(nodes.map((n) => n.id));

  const reverseAdj = new Map();
  for (const edge of edges) {
    if (edge.id.startsWith("trail-")) continue;
    if (!reverseAdj.has(edge.target)) {
      reverseAdj.set(edge.target, []);
    }
    reverseAdj.get(edge.target).push({
      sourceId: edge.source,
      edgeId: edge.id,
      kind: edge.data?.kind
    });
  }

  // Build segment membership map: nodeId → segmentId
  const nodeSegmentMap = new Map();
  for (const node of nodes) {
    if (node?.data?.segmentId) {
      nodeSegmentMap.set(node.id, node.data.segmentId);
    }
  }

  const startSegmentId = nodeSegmentMap.get(startNodeId) || null;

  // Collect all interactive node IDs in the start segment, sorted by creation time
  const segmentInteractiveNodes = nodes
    .filter((n) => n?.data?.nodeKind === "interactive" && n?.data?.segmentId === startSegmentId)
    .sort((a, b) => {
      const timeA = Date.parse(a?.data?.createdAt || "") || 0;
      const timeB = Date.parse(b?.data?.createdAt || "") || 0;
      return timeA - timeB;
    });

  // Build a set of node IDs that are within the maxParentNodes window in the start segment
  const windowNodeIds = new Set();
  // Also track which nodes are interactive (branch nodes are structural, not subject to window)
  const interactiveNodeIds = new Set();
  if (maxParentNodes > 0 && segmentInteractiveNodes.length > 0) {
    // Find the start node's index in the sorted interactive nodes
    const startIndex = segmentInteractiveNodes.findIndex((n) => n.id === startNodeId);
    if (startIndex >= 0) {
      // Include the start node + maxParentNodes predecessors in the same segment
      const windowStart = Math.max(0, startIndex - maxParentNodes);
      for (let i = windowStart; i <= startIndex; i++) {
        windowNodeIds.add(segmentInteractiveNodes[i].id);
      }
    } else {
      // Start node not found among interactive nodes (e.g., branch node) — include all
      for (const n of segmentInteractiveNodes) {
        windowNodeIds.add(n.id);
      }
    }
    for (const n of segmentInteractiveNodes) {
      interactiveNodeIds.add(n.id);
    }
  }
  // If maxParentNodes = 0, windowNodeIds stays empty → only start node highlighted

  // Determine if N1 (first interactive node in segment) is in the window
  const n1Node = segmentInteractiveNodes.length > 0 ? segmentInteractiveNodes[0] : null;
  const n1InWindow = n1Node && windowNodeIds.has(n1Node.id);

  const highlightedNodes = new Set();
  const highlightedEdges = new Set();

  // Queue entries: { nodeId, parentBudget, inStartSegment }
  // parentBudget = null  → still in start node's own segment
  // parentBudget = N     → in parent segment, N edges remaining
  // inStartSegment       → whether this node belongs to the start segment
  const queue = [{ nodeId: startNodeId, parentBudget: null, inStartSegment: true }];

  while (queue.length > 0) {
    const { nodeId, parentBudget, inStartSegment } = queue.shift();
    if (highlightedNodes.has(nodeId)) continue;
    if (!nodeIds.has(nodeId)) continue;

    // In the start segment, check maxParentNodes window (only for interactive nodes)
    if (inStartSegment && maxParentNodes >= 0 && interactiveNodeIds.has(nodeId)) {
      if (maxParentNodes === 0 && nodeId !== startNodeId) {
        // maxParentNodes = 0: only highlight the start node itself
        continue;
      }
      if (maxParentNodes > 0 && !windowNodeIds.has(nodeId)) {
        // Node is outside the window — skip
        continue;
      }
    }

    highlightedNodes.add(nodeId);

    const incoming = reverseAdj.get(nodeId) || [];
    for (const { sourceId, edgeId, kind } of incoming) {
      // Crossing fork-anchor = entering parent segment
      if (kind === "fork-anchor") {
        // Only cross if N1 is in the window (no gap in context)
        if (!n1InWindow) continue;

        if (parentBudget !== null) {
          // Already in a parent → don't cross into grandparent
          continue;
        }
        // First fork-anchor crossing: allow lastNMessages - 1 edges in parent
        highlightedEdges.add(edgeId);
        queue.push({ nodeId: sourceId, parentBudget: lastNMessages - 1, inStartSegment: false });
        continue;
      }

      // Within same segment
      if (parentBudget === null) {
        // In start segment — still check window
        const sourceInStartSegment = nodeSegmentMap.get(sourceId) === startSegmentId;
        highlightedEdges.add(edgeId);
        queue.push({ nodeId: sourceId, parentBudget: null, inStartSegment: sourceInStartSegment });
        continue;
      }

      // In parent segment with limited budget
      if (parentBudget <= 0) continue;
      highlightedEdges.add(edgeId);
      queue.push({ nodeId: sourceId, parentBudget: parentBudget - 1, inStartSegment: false });
    }
  }

  // Post-filter: only keep edges where both endpoints are highlighted nodes.
  // Edges are added eagerly during BFS before the source node passes the window check,
  // so an edge leading to a node outside the maxParentNodes window may be falsely included.
  const edgeMap = new Map(edges.map((e) => [e.id, e]));
  const filteredEdges = new Set();
  for (const edgeId of highlightedEdges) {
    const edge = edgeMap.get(edgeId);
    if (edge && highlightedNodes.has(edge.source) && highlightedNodes.has(edge.target)) {
      filteredEdges.add(edgeId);
    }
  }

  return { highlightedNodes, highlightedEdges: filteredEdges };
}

function applyTrailToGraph(nodes, edges, highlightedEdges) {
  // Remove stale trail-style edges and reset all edges to default (no highlight)
  const cleanEdges = edges
    .filter((e) => !e.id.startsWith("trail-"))
    .map((e) => {
      const { style, animated, ...rest } = e;
      return rest;
    });

  // Apply highlight style directly to edges in the trail path
  const resultEdges = cleanEdges.map((e) => {
    if (highlightedEdges.has(e.id)) {
      return {
        ...e,
        style: {
          stroke: "#fde68a",
          strokeWidth: 6,
        },
        animated: true,
      };
    }
    return e;
  });

  return { nodes, edges: resultEdges };
}

function readStoredPositions() {
  try {
    const raw = window.localStorage.getItem(TREE_NODE_POSITIONS_KEY);
    if (!raw) {
      return {};
    }

    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function readStoredPositionsForChat(chatId) {
  if (!chatId) {
    return new Map();
  }

  const all = readStoredPositions();
  const forChat = all[chatId];
  if (!forChat || typeof forChat !== "object") {
    return new Map();
  }

  const entries = [];
  for (const [nodeId, point] of Object.entries(forChat)) {
    if (
      point &&
      typeof point === "object" &&
      Number.isFinite(point.x) &&
      Number.isFinite(point.y)
    ) {
      entries.push([nodeId, { x: point.x, y: point.y }]);
    }
  }

  return new Map(entries);
}

function writeStoredPositionsForChat(chatId, positionMap) {
  if (!chatId) {
    return;
  }

  const all = readStoredPositions();
  const forChat = {};

  for (const [nodeId, point] of positionMap.entries()) {
    if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y)) {
      continue;
    }
    forChat[nodeId] = { x: point.x, y: point.y };
  }

  all[chatId] = forChat;
  try {
    window.localStorage.setItem(TREE_NODE_POSITIONS_KEY, JSON.stringify(all));
  } catch {
    // ignore storage write errors
  }
}

function TreeCanvasInner() {
  const [graph, setGraph] = useState({
    nodes: [],
    edges: [],
    activeSegmentId: null,
    activeInteractiveNodeId: null,
    structureKey: ""
  });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [showLabels, setShowLabels] = useState(true);
  const [selectedNodeId, setSelectedNodeId] = useState(null);
  const [reactFlowInstance, setReactFlowInstance] = useState(null);
  const [hoverPreview, setHoverPreview] = useState(null);
  const previousStructureRef = useRef("");
  const previousPositionsRef = useRef(new Map());
  const manualPositionsRef = useRef(new Map());
  const loadedChatIdRef = useRef(null);
  const selectedNodeRef = useRef(null);
  const followActiveRef = useRef(false);
  const hoverTimerRef = useRef(null);
  const canvasWrapRef = useRef(null);
  const lastNMessagesRef = useRef(6);
  const maxParentNodesRef = useRef(2);

  const buildStructureKey = useCallback((nodes, edges) => {
    const nodeIds = nodes
      .map((node) => node.id)
      .slice()
      .sort()
      .join("|");
    const edgeIds = edges
      .map((edge) => `${edge.source}->${edge.target}`)
      .slice()
      .sort()
      .join("|");
    return `${nodeIds}::${edgeIds}`;
  }, []);

  const alignInteractiveNodesToFlow = useCallback((nodes) => {
    const nextNodes = nodes.map((node) => ({ ...node, position: { ...node.position } }));
    const nodeById = new Map(nextNodes.map((node) => [node.id, node]));
    const groupedBySegment = new Map();

    for (const node of nextNodes) {
      if (node?.data?.nodeKind !== "interactive") {
        continue;
      }
      const segmentId = node.data.segmentId;
      if (!segmentId) {
        continue;
      }
      if (!groupedBySegment.has(segmentId)) {
        groupedBySegment.set(segmentId, []);
      }
      groupedBySegment.get(segmentId).push(node);
    }

    for (const [segmentId, interactiveNodes] of groupedBySegment.entries()) {
      interactiveNodes.sort((a, b) => {
        const timeA = Date.parse(a?.data?.createdAt || "") || 0;
        const timeB = Date.parse(b?.data?.createdAt || "") || 0;
        if (timeA !== timeB) {
          return timeA - timeB;
        }
        return String(a.id).localeCompare(String(b.id));
      });

      for (let index = 0; index < interactiveNodes.length; index += 1) {
        const current = interactiveNodes[index];
        const hasManualPosition = manualPositionsRef.current.has(current.id);
        if (hasManualPosition) {
          continue;
        }

        if (index > 0) {
          const prev = interactiveNodes[index - 1];
          current.position = {
            x: prev.position.x,
            y: prev.position.y + 88
          };
          continue;
        }

        const branchNode = nodeById.get(`branch-${segmentId}`);
        if (branchNode) {
          current.position = {
            x: branchNode.position.x + INTERACTIVE_CENTER_OFFSET_X,
            y: branchNode.position.y + 180
          };
        }
      }
    }

    return nextNodes;
  }, []);

  const loadTree = useCallback(async () => {
    setError("");
    setIsLoading(true);

    // When chat content was updated (new message created), forget the manual
    // node selection and follow the API's activeInteractiveNodeId instead.
    if (followActiveRef.current) {
      selectedNodeRef.current = null;
      followActiveRef.current = false;
    }

    try {
      const treeDto = await fetchTreeGraph();
      const fallbackSelected = selectedNodeRef.current || treeDto?.activeInteractiveNodeId || null;
      const mapped = mapTreeDtoToFlow(treeDto, showLabels, fallbackSelected);
      lastNMessagesRef.current = mapped.lastNMessages ?? 6;
      maxParentNodesRef.current = mapped.maxParentNodes ?? 2;

      if (mapped.activeChatId && loadedChatIdRef.current !== mapped.activeChatId) {
        loadedChatIdRef.current = mapped.activeChatId;
        manualPositionsRef.current = readStoredPositionsForChat(mapped.activeChatId);
        previousPositionsRef.current = new Map();
        previousStructureRef.current = "";
      }

      const structureKey = buildStructureKey(mapped.nodes, mapped.edges);
      let layouted;

      if (previousStructureRef.current === structureKey) {
        layouted = {
          nodes: mapped.nodes.map((node) => {
            const manualPosition = manualPositionsRef.current.get(node.id);
            const previousPosition = previousPositionsRef.current.get(node.id);
            const nextPosition = manualPosition || previousPosition;
            return nextPosition ? { ...node, position: nextPosition } : node;
          }),
          edges: mapped.edges
        };
      } else {
        layouted = applyTreeLayout(mapped.nodes, mapped.edges);
        layouted = {
          ...layouted,
          nodes: alignInteractiveNodesToFlow(
            layouted.nodes.map((node) => {
              const manualPosition = manualPositionsRef.current.get(node.id);
              return manualPosition ? { ...node, position: manualPosition } : node;
            })
          )
        };
        previousStructureRef.current = structureKey;
        previousPositionsRef.current = new Map(layouted.nodes.map((node) => [node.id, node.position]));
      }

      let effectiveSelected = null;
      if (fallbackSelected && mapped.nodes.some((node) => node.id === fallbackSelected)) {
        effectiveSelected = fallbackSelected;
      } else if (mapped.nodes.length > 0) {
        effectiveSelected = mapped.nodes[0].id;
      }
      setSelectedNodeId(effectiveSelected);
      selectedNodeRef.current = effectiveSelected;

      const { highlightedEdges } = effectiveSelected
        ? computeContextPredecessors(effectiveSelected, layouted.nodes, layouted.edges, { lastNMessages: mapped.lastNMessages, maxParentNodes: mapped.maxParentNodes })
        : { highlightedEdges: new Set() };

      const withTrail = applyTrailToGraph(layouted.nodes, layouted.edges, highlightedEdges);

      setGraph({
        nodes: withTrail.nodes,
        edges: withTrail.edges,
        activeSegmentId: mapped.activeSegmentId,
        activeChatId: mapped.activeChatId,
        activeInteractiveNodeId: mapped.activeInteractiveNodeId,
        structureKey
      });
    } catch (requestError) {
      setError(requestError.message || "Failed to load tree");
    } finally {
      setIsLoading(false);
    }
  }, [alignInteractiveNodesToFlow, buildStructureKey, showLabels]);

  const onNodesChange = useCallback((changes) => {
    setGraph((previous) => {
      const updatedNodes = applyNodeChanges(changes, previous.nodes);
      const nodeByIdBefore = new Map(previous.nodes.map((node) => [node.id, node]));
      const nodeByIdAfter = new Map(updatedNodes.map((node) => [node.id, node]));
      const adjacency = new Map();

      for (const edge of previous.edges) {
        if (!adjacency.has(edge.source)) {
          adjacency.set(edge.source, []);
        }
        adjacency.get(edge.source).push(edge.target);
      }

      const directlyChangedIds = new Set(
        changes.filter((change) => change.type === "position").map((change) => change.id)
      );

      function getDescendants(startId) {
        const visited = new Set();
        const queue = [...(adjacency.get(startId) || [])];

        while (queue.length > 0) {
          const currentId = queue.shift();
          if (visited.has(currentId)) {
            continue;
          }
          visited.add(currentId);
          const next = adjacency.get(currentId) || [];
          for (const nextId of next) {
            if (!visited.has(nextId)) {
              queue.push(nextId);
            }
          }
        }

        return visited;
      }

      for (const change of changes) {
        if (change.type !== "position") {
          continue;
        }

        const beforeNode = nodeByIdBefore.get(change.id);
        const afterNode = nodeByIdAfter.get(change.id);
        if (!beforeNode || !afterNode) {
          continue;
        }

        const deltaX = afterNode.position.x - beforeNode.position.x;
        const deltaY = afterNode.position.y - beforeNode.position.y;
        if (deltaX === 0 && deltaY === 0) {
          continue;
        }

        const descendants = getDescendants(change.id);
        for (const descendantId of descendants) {
          if (directlyChangedIds.has(descendantId)) {
            continue;
          }

          const descendantNode = nodeByIdAfter.get(descendantId);
          if (!descendantNode) {
            continue;
          }

          descendantNode.position = {
            x: descendantNode.position.x + deltaX,
            y: descendantNode.position.y + deltaY
          };
        }
      }

      for (const change of changes) {
        if (change.type === "position" && change.position) {
          manualPositionsRef.current.set(change.id, change.position);
        }
      }

      for (const node of updatedNodes) {
        manualPositionsRef.current.set(node.id, node.position);
      }

      previousPositionsRef.current = new Map(updatedNodes.map((node) => [node.id, node.position]));

      writeStoredPositionsForChat(previous.activeChatId, manualPositionsRef.current);

      return {
        ...previous,
        nodes: updatedNodes
      };
    });
  }, []);

  useEffect(() => {
    loadTree();
  }, [loadTree]);

  useEffect(() => {
    const handler = () => {
      followActiveRef.current = true;
    };
    window.addEventListener("chattree:follow-active", handler);
    return () => {
      window.removeEventListener("chattree:follow-active", handler);
    };
  }, []);

  useEffect(() => {
    const handler = () => {
      loadTree();
    };
    window.addEventListener("chattree:state-updated", handler);
    return () => {
      window.removeEventListener("chattree:state-updated", handler);
    };
  }, [loadTree]);

  useEffect(() => {
    if (!reactFlowInstance || !graph.structureKey) {
      return;
    }

    const animationFrameId = window.requestAnimationFrame(() => {
      reactFlowInstance.fitView({ duration: 0, padding: 0.2 });
    });

    const delayedFitTimer = window.setTimeout(() => {
      reactFlowInstance.fitView({ duration: 280, padding: 0.2 });
    }, 120);

    return () => {
      window.cancelAnimationFrame(animationFrameId);
      window.clearTimeout(delayedFitTimer);
    };
  }, [reactFlowInstance, graph.structureKey]);

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current) {
        clearTimeout(hoverTimerRef.current);
      }
    };
  }, []);

  const onNodeClick = useCallback(
    async (_event, node) => {
      if (!node?.id) {
        return;
      }

      setSelectedNodeId(node.id);
      selectedNodeRef.current = node.id;

      setGraph((previous) => {
        const { highlightedEdges } = computeContextPredecessors(
          node.id,
          previous.nodes,
          previous.edges,
          { lastNMessages: lastNMessagesRef.current, maxParentNodes: maxParentNodesRef.current }
        );

        const nodesWithoutHighlight = previous.nodes.map((currentNode) => ({
          ...currentNode,
          data: {
            ...currentNode.data,
            isSelected: currentNode.id === node.id
          }
        }));

        const withTrail = applyTrailToGraph(
          nodesWithoutHighlight,
          previous.edges,
          highlightedEdges
        );

        return {
          ...previous,
          nodes: withTrail.nodes,
          edges: withTrail.edges
        };
      });

      window.dispatchEvent(
        new CustomEvent("chattree:tree-node-selected", {
          detail: {
            nodeKind: node.data?.nodeKind,
            segmentId: node.data?.segmentId,
            messageId: node.data?.nodeKind === "interactive" ? node.data?.messageId : null
          }
        })
      );

      try {
        const nodeKind = node.data?.nodeKind;

        let switched = false;

        if (nodeKind === "interactive") {
          const targetSegmentId = node.data?.segmentId;
          const targetMessageId = node.data?.messageId;
          if (targetSegmentId && targetSegmentId !== graph.activeSegmentId) {
            await switchSegment(targetSegmentId);
            switched = true;
          }
          if (targetSegmentId && targetMessageId) {
            window.dispatchEvent(
              new CustomEvent("chattree:focus-message", {
                detail: {
                  segmentId: targetSegmentId,
                  messageId: targetMessageId
                }
              })
            );
          }
        } else if (node.id !== graph.activeSegmentId) {
          await switchSegment(node.data?.segmentId || node.id);
          switched = true;
        }

        if (switched) {
          window.dispatchEvent(new CustomEvent("chattree:state-updated"));
        }
      } catch (requestError) {
        setError(requestError.message || "Failed to switch segment");
      }
    },
    [graph.activeSegmentId]
  );

  const onFitView = useCallback(() => {
    reactFlowInstance?.fitView({ duration: 350, padding: 0.2 });
  }, [reactFlowInstance]);

  const toRgba = useCallback((hexColor, alpha) => {
    if (typeof hexColor !== "string") {
      return `rgba(148, 163, 184, ${alpha})`;
    }

    const value = hexColor.replace("#", "").trim();
    if (value.length !== 6) {
      return `rgba(148, 163, 184, ${alpha})`;
    }

    const r = Number.parseInt(value.slice(0, 2), 16);
    const g = Number.parseInt(value.slice(2, 4), 16);
    const b = Number.parseInt(value.slice(4, 6), 16);

    if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) {
      return `rgba(148, 163, 184, ${alpha})`;
    }

    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }, []);

  const truncateText = useCallback((value, maxLength = 100) => {
    if (!value) {
      return "";
    }
    const normalized = String(value).replace(/\s+/g, " ").trim();
    if (normalized.length <= maxLength) {
      return normalized;
    }
    return `${normalized.slice(0, maxLength)}...`;
  }, []);

  const onNodeMouseEnter = useCallback(
    (event, node) => {
      if (node?.data?.nodeKind !== "interactive") {
        return;
      }

      if (hoverTimerRef.current) {
        clearTimeout(hoverTimerRef.current);
      }

      const wrapRect = canvasWrapRef.current?.getBoundingClientRect();
      const relativeX = wrapRect ? event.clientX - wrapRect.left : 24;
      const relativeY = wrapRect ? event.clientY - wrapRect.top : 24;

      hoverTimerRef.current = setTimeout(() => {
        setHoverPreview({
          x: relativeX + 16,
          y: relativeY + 16,
          color: node.data?.color || "#94a3b8",
          userPreview: truncateText(node.data?.userContent || "", 100),
          assistantPreview: truncateText(node.data?.assistantContent || "", 100)
        });
      }, 650);
    },
    [truncateText]
  );

  const onNodeMouseLeave = useCallback(() => {
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    setHoverPreview(null);
  }, []);

  const onCenterActive = useCallback(() => {
    if (!reactFlowInstance || !graph.nodes.length) {
      return;
    }
    const preferredId = graph.activeInteractiveNodeId || graph.activeSegmentId;
    const activeNode = graph.nodes.find((node) => node.id === preferredId);
    if (!activeNode) {
      return;
    }
    reactFlowInstance.setCenter(activeNode.position.x + 12, activeNode.position.y + 12, {
      zoom: 1.1,
      duration: 300
    });
  }, [graph.activeInteractiveNodeId, graph.activeSegmentId, graph.nodes, reactFlowInstance]);

  const nodeTypes = useMemo(
    () => ({
      segmentNode: SegmentNode,
      interactiveNode: InteractiveNode
    }),
    []
  );

  return (
    <section className="tree-panel">
      <header className="tree-header">
        <h2>Logic Tree</h2>
        <p>Each small circle is one assistant reply. Click to focus that reply. Yellow dashed trail shows context memory range.</p>
      </header>

      <TreeToolbar
        onFitView={onFitView}
        onCenterActive={onCenterActive}
        onToggleLabels={() => setShowLabels((value) => !value)}
        showLabels={showLabels}
        isLoading={isLoading}
      />

      {error ? <p className="tree-error">{error}</p> : null}

      <div className="tree-canvas-wrap" ref={canvasWrapRef}>
        <BranchActionButtons />
        <ReactFlow
          nodes={graph.nodes}
          edges={graph.edges}
          nodeTypes={nodeTypes}

          onNodeClick={onNodeClick}
          onNodeMouseEnter={onNodeMouseEnter}
          onNodeMouseLeave={onNodeMouseLeave}
          onNodesChange={onNodesChange}
          onInit={setReactFlowInstance}
          nodesDraggable
          nodesConnectable={false}
          elementsSelectable
          attributionPosition="bottom-left"
          proOptions={{ hideAttribution: true }}
        >
          <MiniMap pannable zoomable />
          <Controls position="bottom-right" />
          <Background gap={18} size={1} />
        </ReactFlow>

        {hoverPreview ? (
          <div
            className="tree-hover-preview"
            style={{
              left: `${hoverPreview.x}px`,
              top: `${hoverPreview.y}px`,
              borderColor: toRgba(hoverPreview.color, 0.5),
              background: toRgba(hoverPreview.color, 0.25)
            }}
          >
            <p>
              <strong>User:</strong> {hoverPreview.userPreview || "(none)"}
            </p>
            <p>
              <strong>Assistant:</strong> {hoverPreview.assistantPreview || "(none)"}
            </p>
          </div>
        ) : null}
      </div>
    </section>
  );
}

export default function TreeCanvas() {
  return (
    <ReactFlowProvider>
      <TreeCanvasInner />
    </ReactFlowProvider>
  );
}
