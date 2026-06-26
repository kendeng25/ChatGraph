import { DEFAULT_SESSION_ID, getSessionState } from "../db/sessionRepository.js";
import { ensureSessionInitialized } from "./segmentService.js";
import { appConfig } from "../config/appConfig.js";
import {
  getActiveTreeContext,
  listAssistantMessagesForTree,
  listMessagesForTree,
  listSegmentLinksForTree,
  listSegmentsForTree
} from "../db/treeRepository.js";
import { listAttachmentsByMessageIds } from "../db/attachmentRepository.js";
import { listSearchItemsByMessageIds } from "../db/messageRepository.js";

function toInteractiveNodeId(messageId) {
  return `msg-${messageId}`;
}

function toBranchNodeId(segmentId) {
  return `branch-${segmentId}`;
}

function buildTreeFromAssistantMessages({ segments, links, assistantMessages, allMessages, activeSegmentId }) {
  const segmentById = new Map(segments.map((segment) => [segment.id, segment]));
  const assistantBySegment = new Map();
  const messagesBySegment = new Map();

  for (const message of allMessages) {
    if (!messagesBySegment.has(message.segmentId)) {
      messagesBySegment.set(message.segmentId, []);
    }
    messagesBySegment.get(message.segmentId).push(message);
  }

  for (const message of assistantMessages) {
    if (!assistantBySegment.has(message.segmentId)) {
      assistantBySegment.set(message.segmentId, []);
    }
    assistantBySegment.get(message.segmentId).push(message);
  }

  const nodes = [];
  const edges = [];

  let activeInteractiveNodeId = null;
  const activeSegmentMessages = assistantBySegment.get(activeSegmentId) || [];
  if (activeSegmentMessages.length > 0) {
    activeInteractiveNodeId = toInteractiveNodeId(activeSegmentMessages[activeSegmentMessages.length - 1].id);
  }

  for (const segment of segments) {
    const messages = assistantBySegment.get(segment.id) || [];
    const segmentMessages = messagesBySegment.get(segment.id) || [];

    nodes.push({
      id: toBranchNodeId(segment.id),
      nodeKind: "branch",
      segmentId: segment.id,
      segmentType: segment.type,
      label: segment.label,
      createdAt: segment.createdAt,
      isActive: segment.id === activeSegmentId
    });

    for (const message of messages) {
      const assistantIndex = segmentMessages.findIndex((item) => item.id === message.id);
      let nearestUserContent = null;
      let nearestUserMessageId = null;

      if (assistantIndex > 0) {
        for (let pointer = assistantIndex - 1; pointer >= 0; pointer -= 1) {
          if (segmentMessages[pointer].role === "user") {
            nearestUserContent = segmentMessages[pointer].content;
            nearestUserMessageId = segmentMessages[pointer].id;
            break;
          }
        }
      }

      nodes.push({
        id: toInteractiveNodeId(message.id),
        nodeKind: "interactive",
        segmentId: segment.id,
        messageId: message.id,
        segmentType: segment.type,
        userContent: nearestUserContent,
        nearestUserMessageId,
        assistantContent: message.content,
        createdAt: message.createdAt,
        isActive: toInteractiveNodeId(message.id) === activeInteractiveNodeId
      });
    }

    if (messages.length > 0) {
      edges.push({
        source: toBranchNodeId(segment.id),
        target: toInteractiveNodeId(messages[0].id),
        kind: "segment-start",
        segmentId: segment.id
      });
    }

    for (let index = 1; index < messages.length; index += 1) {
      edges.push({
        source: toInteractiveNodeId(messages[index - 1].id),
        target: toInteractiveNodeId(messages[index].id),
        kind: "segment-flow",
        segmentId: segment.id
      });
    }
  }

  for (const link of links) {
    const parentMessages = assistantBySegment.get(link.source) || [];
    const childMessages = assistantBySegment.get(link.target) || [];

    let sourceMessageId = null;
    if (link.forkFromMessageId) {
      const exists = parentMessages.some((message) => message.id === link.forkFromMessageId);
      if (exists) {
        sourceMessageId = link.forkFromMessageId;
      }
    }

    if (!sourceMessageId && parentMessages.length > 0) {
      sourceMessageId = parentMessages[parentMessages.length - 1].id;
    }

    const parentSegment = segmentById.get(link.source);
    const childSegment = segmentById.get(link.target);
    if (!parentSegment || !childSegment) {
      continue;
    }

    const sourceNodeId = sourceMessageId ? toInteractiveNodeId(sourceMessageId) : toBranchNodeId(link.source);

    edges.push({
      source: sourceNodeId,
      target: toBranchNodeId(link.target),
      kind: "fork-anchor"
    });

    if (childMessages.length === 0) {
      continue;
    }
  }

  return {
    nodes,
    edges,
    activeInteractiveNodeId
  };
}

export function buildTreeGraph(sessionId = DEFAULT_SESSION_ID) {
  ensureSessionInitialized(sessionId);

  const sessionState = getSessionState(sessionId);
  const context = getActiveTreeContext(sessionId);

  if (!context?.activeChatId) {
    return {
      nodes: [],
      edges: [],
      activeChatId: sessionState?.activeChatId || null,
      activeSegmentId: sessionState?.activeSegmentId || null,
      activeInteractiveNodeId: null,
      lastNMessages: appConfig.context.lastNMessages,
      maxParentNodes: appConfig.context.maxParentNodes
    };
  }

  const segments = listSegmentsForTree(context.activeChatId);
  const links = listSegmentLinksForTree(context.activeChatId);
  const assistantMessages = listAssistantMessagesForTree(context.activeChatId);
  const allMessages = listMessagesForTree(context.activeChatId);
  const graph = buildTreeFromAssistantMessages({
    segments,
    links,
    assistantMessages,
    allMessages,
    activeSegmentId: context.activeSegmentId
  });

  // Enrich interactive nodes with attachment and search metadata
  // Attachments are linked to the user message that precedes each assistant reply.
  // Collect the nearest user message ID for each interactive node.
  const userMessageIds = graph.nodes
    .filter((node) => node.nodeKind === "interactive" && node.nearestUserMessageId)
    .map((node) => node.nearestUserMessageId);

  const attachmentsByUserMsg = new Map();
  const searchByMessage = new Map();

  if (userMessageIds.length > 0) {
    const uniqueUserMsgIds = [...new Set(userMessageIds)];
    const attachments = listAttachmentsByMessageIds(uniqueUserMsgIds);
    for (const attachment of attachments) {
      if (!attachmentsByUserMsg.has(attachment.messageId)) {
        attachmentsByUserMsg.set(attachment.messageId, []);
      }
      attachmentsByUserMsg.get(attachment.messageId).push(attachment);
    }
  }

  const interactiveNodeIds = graph.nodes
    .filter((node) => node.nodeKind === "interactive")
    .map((node) => node.messageId);

  if (interactiveNodeIds.length > 0) {
    const searchRows = listSearchItemsByMessageIds(interactiveNodeIds);
    for (const row of searchRows) {
      searchByMessage.set(row.messageId, {
        hasSearch: Boolean(row.hasSearch),
        searchItems: row.searchItems
      });
    }
  }

  const enrichedNodes = graph.nodes.map((node) => {
    if (node.nodeKind !== "interactive" || !node.messageId) {
      return node;
    }

    // Only show attachments from the user message that immediately precedes this assistant reply
    const userAttachments = attachmentsByUserMsg.get(node.nearestUserMessageId) || [];
    const searchMeta = searchByMessage.get(node.messageId);

    const hasImage = userAttachments.some(
      (attachment) => attachment.type === "image"
    );
    const hasPdf = userAttachments.some(
      (attachment) => attachment.type === "pdf"
    );
    const hasSearch = searchMeta?.hasSearch || false;

    let searchItems = null;
    if (searchMeta?.searchItems) {
      try {
        const parsed = JSON.parse(searchMeta.searchItems);
        if (Array.isArray(parsed)) {
          searchItems = parsed;
        }
      } catch {
        // ignore parse errors
      }
    }

    return {
      ...node,
      hasImage,
      hasPdf,
      hasSearch,
      attachments: userAttachments.map((attachment) => ({
        type: attachment.type,
        originalName: attachment.originalName
      })),
      searchItems
    };
  });

  return {
    nodes: enrichedNodes,
    edges: graph.edges,
    activeChatId: context.activeChatId,
    activeSegmentId: context.activeSegmentId,
    activeInteractiveNodeId: graph.activeInteractiveNodeId,
    lastNMessages: appConfig.context.lastNMessages,
    maxParentNodes: appConfig.context.maxParentNodes
  };
}
