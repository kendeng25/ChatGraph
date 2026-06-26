import crypto from "crypto";
import fs from "fs";
import { appConfig } from "../config/appConfig.js";
import {
  createChat,
  deleteChatById,
  getChatById,
  getFirstChat,
  listChats,
  updateChatActiveSegment
} from "../db/chatRepository.js";
import { db } from "../db/connection.js";
import {
  createMessage,
  getAssistantMessageById,
  getFirstAssistantMessageId,
  getLatestAssistantMessageId,
  listLastMessagesBySegment,
  listLastMessagesBySegmentUntilId,
  listMessagesBySegment,
  listRecentNodeMessageIds
} from "../db/messageRepository.js";
import {
  belongsToChat,
  createSegment,
  createSegmentLink,
  getChildSegmentIds,
  getFirstParentLink,
  getParentLink,
  getFirstParentSegmentId,
  getSegmentByLabelInChat,
  getParentSegmentIds,
  getSegmentById,
  listSegmentsByChat,
  updateSegmentLabel,
  updateSegmentType
} from "../db/segmentRepository.js";
import { DEFAULT_SESSION_ID, getSessionState, upsertSessionState } from "../db/sessionRepository.js";
import { listAttachmentStoragePathsByChatId } from "../db/attachmentRepository.js";

function nowIso() {
  return new Date().toISOString();
}

function formatDefaultForkLabel() {
  return `${appConfig.segment.defaultLabelPrefix} ${new Date().toISOString().slice(11, 19)}`;
}

function formatDefaultChatName(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hour = String(date.getHours()).padStart(2, "0");
  const minute = String(date.getMinutes()).padStart(2, "0");
  return `chat-${year}${month}${day}-${hour}${minute}`;
}

function resolveLabel(label) {
  if (typeof label === "string" && label.trim().length > 0) {
    return label.trim();
  }
  return formatDefaultForkLabel();
}

function resolveChatName(name) {
  if (typeof name === "string" && name.trim().length > 0) {
    return name.trim();
  }
  return formatDefaultChatName();
}

function buildSegmentDto(segment, activeSegmentId) {
  return {
    ...segment,
    parentSegmentIds: getParentSegmentIds(segment.id),
    childSegmentIds: getChildSegmentIds(segment.id),
    isActive: segment.id === activeSegmentId
  };
}

function getLineageToRoot(segmentId) {
  const lineage = [];
  let cursor = segmentId;

  while (cursor) {
    const segment = getSegmentById(cursor);
    if (!segment) {
      break;
    }

    lineage.unshift(segment);
    cursor = getFirstParentSegmentId(segment.id);
  }

  return lineage;
}

function collectSubtreeSegmentIds(rootSegmentId) {
  const visited = new Set();
  const queue = [rootSegmentId];

  while (queue.length > 0) {
    const currentId = queue.shift();
    if (!currentId || visited.has(currentId)) {
      continue;
    }

    visited.add(currentId);
    const children = getChildSegmentIds(currentId);
    for (const childId of children) {
      if (!visited.has(childId)) {
        queue.push(childId);
      }
    }
  }

  return Array.from(visited);
}

function ensureDefaultChatExists() {
  const firstChat = getFirstChat();
  if (firstChat) {
    return firstChat;
  }

  const timestamp = nowIso();
  const chatId = `chat-${crypto.randomUUID()}`;
  const rootSegmentId = `seg-root-${crypto.randomUUID()}`;

  createSegment({
    id: rootSegmentId,
    chatId,
    type: "root",
    label: "Root",
    summary: "Root segment",
    createdAt: timestamp,
    createdBy: "agent"
  });

  createChat({
    id: chatId,
    name: formatDefaultChatName(),
    rootSegmentId,
    activeSegmentId: rootSegmentId,
    createdAt: timestamp,
    updatedAt: timestamp
  });

  return getChatById(chatId);
}

export function ensureSessionInitialized(sessionId = DEFAULT_SESSION_ID) {
  const chat = ensureDefaultChatExists();
  const existingSession = getSessionState(sessionId);

  if (!existingSession) {
    const timestamp = nowIso();
    upsertSessionState({
      sessionId,
      activeChatId: chat.id,
      activeSegmentId: chat.activeSegmentId,
      createdAt: timestamp,
      updatedAt: timestamp
    });
  }

  const sessionState = getSessionState(sessionId);
  if (!sessionState.activeChatId || !getChatById(sessionState.activeChatId)) {
    upsertSessionState({
      sessionId,
      activeChatId: chat.id,
      activeSegmentId: chat.activeSegmentId,
      createdAt: sessionState.createdAt || nowIso(),
      updatedAt: nowIso()
    });
  }

  return getSessionState(sessionId);
}

function getActiveChat(sessionId = DEFAULT_SESSION_ID) {
  const sessionState = ensureSessionInitialized(sessionId);
  const activeChat = getChatById(sessionState.activeChatId);

  if (!activeChat) {
    const error = new Error("Active chat not found");
    error.statusCode = 500;
    error.code = "ACTIVE_CHAT_NOT_FOUND";
    throw error;
  }

  return activeChat;
}

export function listChatsForSession(sessionId = DEFAULT_SESSION_ID) {
  const sessionState = ensureSessionInitialized(sessionId);
  return {
    activeChatId: sessionState.activeChatId,
    chats: listChats()
  };
}

export function createNewChat({ name, sessionId = DEFAULT_SESSION_ID }) {
  ensureSessionInitialized(sessionId);

  const timestamp = nowIso();
  const chatId = `chat-${crypto.randomUUID()}`;
  const rootSegmentId = `seg-root-${crypto.randomUUID()}`;

  createSegment({
    id: rootSegmentId,
    chatId,
    type: "root",
    label: "Root",
    summary: "Root segment",
    createdAt: timestamp,
    createdBy: "agent"
  });

  createChat({
    id: chatId,
    name: resolveChatName(name),
    rootSegmentId,
    activeSegmentId: rootSegmentId,
    createdAt: timestamp,
    updatedAt: timestamp
  });

  upsertSessionState({
    sessionId,
    activeChatId: chatId,
    activeSegmentId: rootSegmentId,
    createdAt: timestamp,
    updatedAt: timestamp
  });

  return {
    activeChatId: chatId,
    chat: getChatById(chatId)
  };
}

export function switchActiveChat({ chatId, sessionId = DEFAULT_SESSION_ID }) {
  ensureSessionInitialized(sessionId);

  const chat = getChatById(chatId);
  if (!chat) {
    const error = new Error("Target chat not found");
    error.statusCode = 404;
    error.code = "CHAT_NOT_FOUND";
    throw error;
  }

  upsertSessionState({
    sessionId,
    activeChatId: chat.id,
    activeSegmentId: chat.activeSegmentId,
    createdAt: nowIso(),
    updatedAt: nowIso()
  });

  return {
    activeChatId: chat.id,
    chat
  };
}

export function deleteChat({ chatId, sessionId = DEFAULT_SESSION_ID }) {
  const chat = getChatById(chatId);
  if (!chat) {
    const error = new Error("Target chat not found");
    error.statusCode = 404;
    error.code = "CHAT_NOT_FOUND";
    throw error;
  }

  const allChats = listChats();
  if (allChats.length <= 1) {
    const error = new Error("Cannot delete the last chat");
    error.statusCode = 400;
    error.code = "CANNOT_DELETE_LAST_CHAT";
    throw error;
  }

  // Collect attachment storage paths BEFORE transaction (CASCADE will remove DB records)
  const storagePaths = listAttachmentStoragePathsByChatId(chatId);

  // Determine fallback chat if deleting the active one
  const sessionState = getSessionState(sessionId);
  const isActiveChat = sessionState && sessionState.activeChatId === chatId;
  const fallbackChat = isActiveChat ? allChats.find((c) => c.id !== chatId) : null;

  const now = nowIso();
  const segmentRows = listSegmentsByChat(chatId);
  const segmentIds = segmentRows.map((s) => s.id);

  const transaction = db.transaction(() => {
    // Update session_state: switch away from deleted chat if it was active
    if (isActiveChat && fallbackChat) {
      upsertSessionState({
        sessionId,
        activeChatId: fallbackChat.id,
        activeSegmentId: fallbackChat.activeSegmentId,
        createdAt: now,
        updatedAt: now
      });
    } else {
      // Clear any lingering session_state reference to this chat
      db.prepare(
        "UPDATE session_state SET active_chat_id = NULL WHERE active_chat_id = ?"
      ).run(chatId);
    }

    // Delete all segments for this chat (CASCADE handles messages, segment_links, etc.)
    if (segmentIds.length > 0) {
      const placeholders = segmentIds.map(() => "?").join(", ");
      db.prepare(`DELETE FROM segments WHERE id IN (${placeholders})`).run(...segmentIds);
    }

    // Delete the chat record (CASCADE handles remaining attachments, memory_records, pdf_documents)
    deleteChatById(chatId);
  });

  transaction();

  // Best-effort physical file cleanup
  for (const filePath of storagePaths) {
    try {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    } catch (_) {
      // best-effort: file may already be gone or inaccessible
    }
  }

  return {
    deleted: true,
    newActiveChatId: isActiveChat && fallbackChat ? fallbackChat.id : null
  };
}

export function listSegmentSummaries(sessionId = DEFAULT_SESSION_ID) {
  const activeChat = getActiveChat(sessionId);
  const segmentRows = listSegmentsByChat(activeChat.id);

  return {
    activeChatId: activeChat.id,
    activeSegmentId: activeChat.activeSegmentId,
    segments: segmentRows.map((segment) => buildSegmentDto(segment, activeChat.activeSegmentId))
  };
}

export function createForkSegment({
  parentSegmentId,
  label,
  forkFromMessageId,
  createdBy = "user",
  sessionId = DEFAULT_SESSION_ID
}) {
  const activeChat = getActiveChat(sessionId);

  const parentSegment = getSegmentById(parentSegmentId);
  if (!parentSegment || parentSegment.chatId !== activeChat.id) {
    const error = new Error("Parent segment not found in active chat");
    error.statusCode = 404;
    error.code = "SEGMENT_NOT_FOUND";
    throw error;
  }

  const timestamp = nowIso();
  const forkSegmentId = `seg-${crypto.randomUUID()}`;
  const resolvedForkAnchorMessageId =
    forkFromMessageId !== undefined ? Number(forkFromMessageId) : getLatestAssistantMessageId(parentSegmentId);

  if (resolvedForkAnchorMessageId !== null) {
    const anchorMessage = getAssistantMessageById(parentSegmentId, resolvedForkAnchorMessageId);
    if (!anchorMessage) {
      const error = new Error("Fork anchor message must be an assistant message inside parent segment");
      error.statusCode = 400;
      error.code = "INVALID_FORK_ANCHOR_MESSAGE";
      throw error;
    }
  }

  createSegment({
    id: forkSegmentId,
    chatId: activeChat.id,
    type: "tip",
    label: resolveLabel(label),
    summary: null,
    createdAt: timestamp,
    createdBy
  });

  createSegmentLink({
    parentSegmentId,
    childSegmentId: forkSegmentId,
    createdAt: timestamp,
    forkFromMessageId: resolvedForkAnchorMessageId
  });

  updateSegmentType(parentSegmentId, parentSegment.type === "root" ? "root" : "fork");
  updateChatActiveSegment(activeChat.id, forkSegmentId);

  upsertSessionState({
    sessionId,
    activeChatId: activeChat.id,
    activeSegmentId: forkSegmentId,
    createdAt: timestamp,
    updatedAt: timestamp
  });

  const createdSegment = getSegmentById(forkSegmentId);

  return {
    activeChatId: activeChat.id,
    activeSegmentId: forkSegmentId,
    segment: buildSegmentDto(createdSegment, forkSegmentId)
  };
}

export function createMergeSegment({
  parentSegmentIds,
  label,
  parentAnchors,
  createdBy = "user",
  sessionId = DEFAULT_SESSION_ID
}) {
  const activeChat = getActiveChat(sessionId);

  const uniqueParentIds = Array.from(new Set(parentSegmentIds || []));
  if (uniqueParentIds.length < 2) {
    const error = new Error("Merge requires at least two unique parent branches");
    error.statusCode = 400;
    error.code = "INVALID_MERGE_PARENT_COUNT";
    throw error;
  }

  const parents = uniqueParentIds.map((parentId) => getSegmentById(parentId));
  if (parents.some((parent) => !parent || parent.chatId !== activeChat.id)) {
    const error = new Error("One or more parent branches were not found in active chat");
    error.statusCode = 404;
    error.code = "MERGE_PARENT_NOT_FOUND";
    throw error;
  }

  const trimmedLabel = String(label || "").trim();
  if (!trimmedLabel) {
    const error = new Error("Merge branch name is required");
    error.statusCode = 400;
    error.code = "INVALID_MERGE_LABEL";
    throw error;
  }

  const existingWithLabel = getSegmentByLabelInChat(activeChat.id, trimmedLabel);
  if (existingWithLabel) {
    const error = new Error("Branch name already exists in current chat");
    error.statusCode = 409;
    error.code = "SEGMENT_LABEL_CONFLICT";
    throw error;
  }

  const timestamp = nowIso();
  const mergeSegmentId = `seg-${crypto.randomUUID()}`;

  createSegment({
    id: mergeSegmentId,
    chatId: activeChat.id,
    type: "merge",
    label: trimmedLabel,
    summary: null,
    createdAt: timestamp,
    createdBy
  });

  const anchorByParentId = new Map();

  if (Array.isArray(parentAnchors)) {
    for (const anchor of parentAnchors) {
      if (uniqueParentIds.includes(anchor.segmentId)) {
        anchorByParentId.set(anchor.segmentId, anchor.forkFromMessageId);
      }
    }
  }

  for (const parentId of uniqueParentIds) {
    const requestedAnchor = anchorByParentId.has(parentId) ? anchorByParentId.get(parentId) : undefined;
    const resolvedAnchor =
      requestedAnchor === undefined ? getLatestAssistantMessageId(parentId) : requestedAnchor === null ? null : requestedAnchor;

    if (resolvedAnchor !== null) {
      const anchorMessage = getAssistantMessageById(parentId, Number(resolvedAnchor));
      if (!anchorMessage) {
        const error = new Error("Merge anchor message must be an assistant message inside parent segment");
        error.statusCode = 400;
        error.code = "INVALID_MERGE_ANCHOR_MESSAGE";
        throw error;
      }
    }

    createSegmentLink({
      parentSegmentId: parentId,
      childSegmentId: mergeSegmentId,
      createdAt: timestamp,
      forkFromMessageId: resolvedAnchor
    });

    const parent = getSegmentById(parentId);
    if (parent && parent.type !== "root") {
      updateSegmentType(parentId, "fork");
    }
  }

  updateChatActiveSegment(activeChat.id, mergeSegmentId);
  upsertSessionState({
    sessionId,
    activeChatId: activeChat.id,
    activeSegmentId: mergeSegmentId,
    createdAt: timestamp,
    updatedAt: timestamp
  });

  const createdSegment = getSegmentById(mergeSegmentId);
  return {
    activeChatId: activeChat.id,
    activeSegmentId: mergeSegmentId,
    segment: buildSegmentDto(createdSegment, mergeSegmentId)
  };
}

export function switchActiveSegment({ segmentId, sessionId = DEFAULT_SESSION_ID }) {
  ensureSessionInitialized(sessionId);

  const segment = getSegmentById(segmentId);
  if (!segment) {
    const error = new Error("Target segment not found in active chat");
    error.statusCode = 404;
    error.code = "SEGMENT_NOT_FOUND";
    throw error;
  }

  const targetChat = getChatById(segment.chatId);
  if (!targetChat) {
    const error = new Error("Target chat for segment not found");
    error.statusCode = 404;
    error.code = "CHAT_NOT_FOUND";
    throw error;
  }

  updateChatActiveSegment(targetChat.id, segmentId);

  upsertSessionState({
    sessionId,
    activeChatId: targetChat.id,
    activeSegmentId: segmentId,
    createdAt: nowIso(),
    updatedAt: nowIso()
  });

  return {
    activeChatId: targetChat.id,
    activeSegmentId: segmentId,
    segment: buildSegmentDto(segment, segmentId)
  };
}

export function renameSegment({ segmentId, label, sessionId = DEFAULT_SESSION_ID }) {
  const activeChat = getActiveChat(sessionId);

  const segment = getSegmentById(segmentId);
  if (!segment || segment.chatId !== activeChat.id) {
    const error = new Error("Target segment not found in active chat");
    error.statusCode = 404;
    error.code = "SEGMENT_NOT_FOUND";
    throw error;
  }

  if (segment.type === "root") {
    const error = new Error("Root segment cannot be renamed");
    error.statusCode = 400;
    error.code = "ROOT_SEGMENT_RENAME_FORBIDDEN";
    throw error;
  }

  const existingWithLabel = getSegmentByLabelInChat(activeChat.id, label.trim());
  if (existingWithLabel && existingWithLabel.id !== segmentId) {
    const error = new Error("Branch name already exists in current chat");
    error.statusCode = 409;
    error.code = "SEGMENT_LABEL_CONFLICT";
    throw error;
  }

  updateSegmentLabel(segmentId, label.trim());

  const updated = getSegmentById(segmentId);
  return {
    activeChatId: activeChat.id,
    activeSegmentId: activeChat.activeSegmentId,
    segment: buildSegmentDto(updated, activeChat.activeSegmentId)
  };
}

export function deleteSegmentSubtree({ segmentId, sessionId = DEFAULT_SESSION_ID }) {
  const activeChat = getActiveChat(sessionId);

  const segment = getSegmentById(segmentId);
  if (!segment || segment.chatId !== activeChat.id) {
    const error = new Error("Target segment not found in active chat");
    error.statusCode = 404;
    error.code = "SEGMENT_NOT_FOUND";
    throw error;
  }

  if (segment.type === "root") {
    const error = new Error("Root segment cannot be deleted");
    error.statusCode = 400;
    error.code = "ROOT_SEGMENT_DELETE_FORBIDDEN";
    throw error;
  }

  const parentLink = getFirstParentLink(segmentId);
  const fallbackSegmentId = parentLink?.parentSegmentId || activeChat.rootSegmentId;
  const subtreeIds = collectSubtreeSegmentIds(segmentId);
  const nextActiveSegmentId = subtreeIds.includes(activeChat.activeSegmentId)
    ? fallbackSegmentId
    : activeChat.activeSegmentId;

  if (!nextActiveSegmentId) {
    const error = new Error("No valid fallback segment available after deletion");
    error.statusCode = 500;
    error.code = "SEGMENT_DELETE_FALLBACK_FAILED";
    throw error;
  }

  const placeholders = subtreeIds.map(() => "?").join(", ");

  const transaction = db.transaction(() => {
    const now = nowIso();

    db.prepare(
      `
      UPDATE chats
      SET active_segment_id = ?, updated_at = ?
      WHERE id = ? AND active_segment_id IN (${placeholders})
    `
    ).run(nextActiveSegmentId, now, activeChat.id, ...subtreeIds);

    db.prepare(
      `
      UPDATE session_state
      SET active_segment_id = ?, updated_at = ?
      WHERE active_chat_id = ? AND active_segment_id IN (${placeholders})
    `
    ).run(nextActiveSegmentId, now, activeChat.id, ...subtreeIds);

    const deleteStatement = db.prepare("DELETE FROM segments WHERE id = ?");
    for (const id of subtreeIds) {
      deleteStatement.run(id);
    }
  });

  transaction();

  const fallbackParent = fallbackSegmentId ? getSegmentById(fallbackSegmentId) : null;
  if (fallbackParent && fallbackParent.type !== "root") {
    const remainingChildren = getChildSegmentIds(fallbackParent.id);
    updateSegmentType(fallbackParent.id, remainingChildren.length > 0 ? "fork" : "tip");
  }

  updateChatActiveSegment(activeChat.id, nextActiveSegmentId);
  upsertSessionState({
    sessionId,
    activeChatId: activeChat.id,
    activeSegmentId: nextActiveSegmentId,
    createdAt: nowIso(),
    updatedAt: nowIso()
  });

  return {
    activeChatId: activeChat.id,
    activeSegmentId: nextActiveSegmentId,
    deletedSegmentIds: subtreeIds
  };
}

export function getActiveSegment(sessionId = DEFAULT_SESSION_ID) {
  const activeChat = getActiveChat(sessionId);
  const activeSegment = getSegmentById(activeChat.activeSegmentId);

  if (!activeSegment || activeSegment.chatId !== activeChat.id) {
    const error = new Error("Active segment not found");
    error.statusCode = 500;
    error.code = "ACTIVE_SEGMENT_NOT_FOUND";
    throw error;
  }

  return activeSegment;
}

export function listMessagesForSegment(segmentId, sessionId = DEFAULT_SESSION_ID, options = {}) {
  const activeChat = getActiveChat(sessionId);

  if (!belongsToChat(segmentId, activeChat.id)) {
    const error = new Error("Segment not found in active chat");
    error.statusCode = 404;
    error.code = "SEGMENT_NOT_FOUND";
    throw error;
  }

  const includeSystem = options?.includeSystem === true;
  const messages = listMessagesBySegment(segmentId);
  if (includeSystem) {
    return messages;
  }

  return messages.filter((message) => message.role !== "system");
}

export function addMessageToActiveSegment({ role, content, thinking, sessionId = DEFAULT_SESSION_ID }) {
  const activeSegment = getActiveSegment(sessionId);
  const messageId = createMessage({
    segmentId: activeSegment.id,
    role,
    content,
    thinking: thinking || null,
    createdAt: nowIso()
  });

  return {
    activeSegment,
    messageId
  };
}

export function buildContextForActiveSegment(sessionId = DEFAULT_SESSION_ID) {
  const activeSegment = getActiveSegment(sessionId);
  const parentIds = getParentSegmentIds(activeSegment.id);
  const maxParentNodes = appConfig.context.maxParentNodes;

  // Determine current segment messages based on maxParentNodes window
  const currentSegmentEmpty = getLatestAssistantMessageId(activeSegment.id) === null;
  const nodeMessageIds = maxParentNodes > 0 ? listRecentNodeMessageIds(activeSegment.id, maxParentNodes) : [];
  const firstAssistantId = getFirstAssistantMessageId(activeSegment.id);

  // Determine whether N1 is within the window
  const n1InWindow = !currentSegmentEmpty && firstAssistantId !== null && nodeMessageIds.includes(firstAssistantId);

  // Parent injection gate:
  //   - Segment is empty (just forked) → inject parents
  //   - Segment is non-empty and N1 is in window → inject parents
  //   - Segment is non-empty and N1 is NOT in window → skip parents + ancestor summaries
  const injectParents = currentSegmentEmpty || n1InWindow;

  const context = [];

  // --- Merge branch path ---
  if (parentIds.length > 1) {
    if (injectParents) {
      context.push({
        role: "system",
        content: "The following comes from multiple parallel branches, please analyze comprehensively"
      });

      for (const parentId of parentIds) {
        const parentSegment = getSegmentById(parentId);
        if (!parentSegment) {
          continue;
        }

        if (parentSegment.summary) {
          context.push({
            role: "system",
            content: `[Parent Summary][${parentSegment.label}] ${parentSegment.summary}`
          });
        }

        const link = getParentLink(parentId, activeSegment.id);
        let parentTailMessages = [];
        if (link?.forkFromMessageId) {
          parentTailMessages = listLastMessagesBySegmentUntilId(
            parentId,
            appConfig.context.lastNMessages,
            link.forkFromMessageId
          );
        }

        for (const message of parentTailMessages) {
          context.push({ messageId: message.id, role: message.role, content: message.content });
        }
      }
    }

    // Inject current segment messages (truncated by maxParentNodes)
    if (nodeMessageIds.length > 0) {
      const allMessages = listMessagesBySegment(activeSegment.id);
      const idSet = new Set(nodeMessageIds);
      for (const message of allMessages) {
        if (idSet.has(message.id)) {
          context.push({ messageId: message.id, role: message.role, content: message.content });
        }
      }
    }

    return {
      contextMessages: context,
      windowMessageIds: new Set(nodeMessageIds),
      injectParents
    };
  }

  // --- Single-chain path ---
  const lineage = getLineageToRoot(activeSegment.id);

  if (lineage.length === 0) {
    return {
      contextMessages: context,
      windowMessageIds: new Set(nodeMessageIds),
      injectParents
    };
  }

  if (injectParents) {
    const currentSegmentInLineage = lineage[lineage.length - 1];
    const immediateParent = lineage.length >= 2 ? lineage[lineage.length - 2] : null;
    const distantAncestors = lineage.slice(0, Math.max(0, lineage.length - 2));

    for (const ancestor of distantAncestors) {
      if (!ancestor.summary) {
        continue;
      }
      context.push({
        role: "system",
        content: `[Ancestor Summary][${ancestor.label}] ${ancestor.summary}`
      });
    }

    if (immediateParent) {
      if (immediateParent.summary) {
        context.push({
          role: "system",
          content: `[Parent Summary][${immediateParent.label}] ${immediateParent.summary}`
        });
      }

      const parentLink = getFirstParentLink(currentSegmentInLineage.id);
      const isLinkedImmediateParent = parentLink && parentLink.parentSegmentId === immediateParent.id;

      let parentTailMessages = [];

      if (isLinkedImmediateParent) {
        if (parentLink.forkFromMessageId) {
          parentTailMessages = listLastMessagesBySegmentUntilId(
            immediateParent.id,
            appConfig.context.lastNMessages,
            parentLink.forkFromMessageId
          );
        }
      } else {
        parentTailMessages = listLastMessagesBySegment(immediateParent.id, appConfig.context.lastNMessages);
      }

      for (const message of parentTailMessages) {
        context.push({ messageId: message.id, role: message.role, content: message.content });
      }
    }
  }

  // Inject current segment messages (truncated by maxParentNodes)
  if (nodeMessageIds.length > 0) {
    const allMessages = listMessagesBySegment(activeSegment.id);
    const idSet = new Set(nodeMessageIds);
    for (const message of allMessages) {
      if (idSet.has(message.id)) {
        context.push({ messageId: message.id, role: message.role, content: message.content });
      }
    }
  }

  return {
    contextMessages: context,
    windowMessageIds: new Set(nodeMessageIds),
    injectParents
  };
}
