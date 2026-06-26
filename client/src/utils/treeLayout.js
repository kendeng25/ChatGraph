const BRANCH_X_SPACING = 0;
const BRANCH_Y_SPACING = 300;
const MESSAGE_Y_SPACING = 88;
const INITIAL_X = 50;
const INITIAL_Y = 40;
const MESSAGE_CENTER_OFFSET_X = 66;

function sortByCreatedAt(a, b) {
  const timeA = Date.parse(a?.data?.createdAt || "") || 0;
  const timeB = Date.parse(b?.data?.createdAt || "") || 0;
  if (timeA !== timeB) {
    return timeA - timeB;
  }
  return String(a.id).localeCompare(String(b.id));
}

export function applyTreeLayout(nodes, edges) {
  const branchNodes = nodes.filter((node) => node?.data?.nodeKind === "branch");
  const interactiveNodes = nodes.filter((node) => node?.data?.nodeKind === "interactive");
  const branchById = new Map(branchNodes.map((node) => [node.id, node]));

  const parentBranchByBranch = new Map();
  const childrenByParent = new Map();

  for (const edge of edges) {
    if (edge?.data?.kind !== "fork-anchor") {
      continue;
    }

    const targetBranch = branchById.get(edge.target);
    const sourceNode = nodes.find((node) => node.id === edge.source);
    if (!targetBranch || !sourceNode) {
      continue;
    }

    const sourceSegmentId = sourceNode.data?.segmentId;
    if (!sourceSegmentId) {
      continue;
    }

    const parentBranchId = `branch-${sourceSegmentId}`;
    if (!parentBranchByBranch.has(targetBranch.id)) {
      parentBranchByBranch.set(targetBranch.id, parentBranchId);
    }

    if (!childrenByParent.has(parentBranchId)) {
      childrenByParent.set(parentBranchId, []);
    }
    childrenByParent.get(parentBranchId).push(targetBranch.id);
  }

  for (const [parentId, childIds] of childrenByParent.entries()) {
    childIds.sort((a, b) => {
      const nodeA = branchById.get(a);
      const nodeB = branchById.get(b);
      if (!nodeA || !nodeB) {
        return String(a).localeCompare(String(b));
      }
      return sortByCreatedAt(nodeA, nodeB);
    });
  }

  const rootBranches = branchNodes
    .filter((branch) => {
      const parentBranchId = parentBranchByBranch.get(branch.id);
      return !parentBranchId || !branchById.has(parentBranchId);
    })
    .sort(sortByCreatedAt);

  const visited = new Set();

  function placeBranchSubtree(branchId, x, y) {
    const branch = branchById.get(branchId);
    if (!branch || visited.has(branchId)) {
      return;
    }

    visited.add(branchId);
    branch.position = { x, y };

    const children = childrenByParent.get(branchId) || [];
    children.forEach((childId, index) => {
      placeBranchSubtree(
        childId,
        x + BRANCH_X_SPACING,
        y + (index + 1) * BRANCH_Y_SPACING
      );
    });
  }

  rootBranches.forEach((branch, index) => {
    placeBranchSubtree(branch.id, INITIAL_X, INITIAL_Y + index * BRANCH_Y_SPACING);
  });

  for (const branch of branchNodes) {
    if (!visited.has(branch.id)) {
      branch.position = {
        x: INITIAL_X,
        y: INITIAL_Y + visited.size * BRANCH_Y_SPACING
      };
      visited.add(branch.id);
    }
  }

  const branchPositionBySegment = new Map();
  for (const branch of branchNodes) {
    const segmentId = branch.data?.segmentId;
    if (segmentId) {
      branchPositionBySegment.set(segmentId, branch.position);
    }
  }

  const messagesBySegment = new Map();
  for (const messageNode of interactiveNodes) {
    const segmentId = messageNode.data?.segmentId;
    if (!segmentId) {
      continue;
    }
    if (!messagesBySegment.has(segmentId)) {
      messagesBySegment.set(segmentId, []);
    }
    messagesBySegment.get(segmentId).push(messageNode);
  }

  for (const [segmentId, messageNodes] of messagesBySegment.entries()) {
    messageNodes.sort(sortByCreatedAt);
    const branchPos = branchPositionBySegment.get(segmentId) || { x: INITIAL_X, y: INITIAL_Y };

    messageNodes.forEach((messageNode, index) => {
      messageNode.position = {
        x: branchPos.x + MESSAGE_CENTER_OFFSET_X,
        y: branchPos.y + 92 + (index + 1) * MESSAGE_Y_SPACING
      };
    });
  }

  return {
    nodes,
    edges
  };
}
