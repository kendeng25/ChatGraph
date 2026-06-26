const BRANCH_COLORS = ["#0f766e", "#2563eb", "#9333ea", "#c2410c", "#0ea5e9", "#059669", "#be185d", "#0891b2"];

function hashText(text) {
  let hash = 0;
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 31 + text.charCodeAt(index)) >>> 0;
  }
  return hash;
}

function getBranchColor(segmentId) {
  if (!segmentId) {
    return BRANCH_COLORS[0];
  }
  return BRANCH_COLORS[hashText(segmentId) % BRANCH_COLORS.length];
}

export function mapTreeDtoToFlow(treeDto, showLabels = true, selectedNodeId = null) {
  const nodes = (treeDto?.nodes || []).map((node) => ({
    id: node.id,
    type: node.nodeKind === "interactive" ? "interactiveNode" : "segmentNode",
    position: { x: 0, y: 0 },
    data: {
      nodeKind: node.nodeKind || "segment",
      label: node.label,
      type: node.type,
      messageCount: Number(node.messageCount || 0),
      segmentType: node.segmentType,
      segmentId: node.segmentId,
      messageId: node.messageId,
      userContent: node.userContent || "",
      assistantContent: node.assistantContent || "",
      createdAt: node.createdAt,
      color: getBranchColor(node.segmentId),
      isActive: Boolean(node.isActive),
      isSelected: selectedNodeId === node.id,
      showLabels,
      hasImage: Boolean(node.hasImage),
      hasPdf: Boolean(node.hasPdf),
      hasSearch: Boolean(node.hasSearch),
      attachments: Array.isArray(node.attachments) ? node.attachments : [],
      searchItems: Array.isArray(node.searchItems) ? node.searchItems : []
    }
  }));

  const edges = (treeDto?.edges || []).map((edge) => ({
    id: `${edge.source}->${edge.target}`,
    source: edge.source,
    target: edge.target,
    sourceHandle: "bottom",
    targetHandle: "top",
    animated: false,
    type: edge.kind === "fork-anchor" ? "bezier" : "straight",
    style: {
      stroke:
        edge.kind === "fork-anchor" ? "#94a3b8" : getBranchColor(edge.segmentId || edge.sourceSegmentId || ""),
      strokeWidth: edge.kind === "fork-anchor" ? 2.4 : 3.2,
      strokeOpacity: edge.kind === "fork-anchor" ? 0.65 : 0.82,
      strokeDasharray: edge.kind === "fork-anchor" ? "7 6" : "none"
    },
    data: {
      kind: edge.kind || "segment-flow",
      segmentId: edge.segmentId || null
    }
  }));

  return {
    nodes,
    edges,
    activeSegmentId: treeDto?.activeSegmentId || null,
    activeChatId: treeDto?.activeChatId || null,
    activeInteractiveNodeId: treeDto?.activeInteractiveNodeId || null,
    lastNMessages: treeDto?.lastNMessages ?? 6,
    maxParentNodes: treeDto?.maxParentNodes ?? 2
  };
}
