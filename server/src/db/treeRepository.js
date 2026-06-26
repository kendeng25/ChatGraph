import { db } from "./connection.js";

export function getActiveTreeContext(sessionId = "default") {
  return (
    db
      .prepare(
        `
      SELECT
        ss.active_chat_id AS activeChatId,
        ss.active_segment_id AS activeSegmentId
      FROM session_state ss
      WHERE ss.session_id = ?
      LIMIT 1
    `
      )
      .get(sessionId) || null
  );
}

export function listSegmentsForTree(chatId) {
  return db
    .prepare(
      `
      SELECT s.id, s.type, s.label, s.created_at AS createdAt
      FROM segments s
      WHERE s.chat_id = ?
      ORDER BY s.created_at ASC
    `
    )
    .all(chatId);
}

export function listSegmentLinksForTree(chatId) {
  return db
    .prepare(
      `
      SELECT
        sl.parent_segment_id AS source,
        sl.child_segment_id AS target,
        sl.fork_from_message_id AS forkFromMessageId
      FROM segment_links sl
      INNER JOIN segments p ON p.id = sl.parent_segment_id
      INNER JOIN segments c ON c.id = sl.child_segment_id
      WHERE p.chat_id = ? AND c.chat_id = ?
      ORDER BY sl.created_at ASC
    `
    )
    .all(chatId, chatId);
}

export function listAssistantMessagesForTree(chatId) {
  return db
    .prepare(
      `
      SELECT
        m.id,
        m.segment_id AS segmentId,
        m.content,
        m.created_at AS createdAt
      FROM messages m
      INNER JOIN segments s ON s.id = m.segment_id
      WHERE s.chat_id = ? AND m.role = 'assistant'
      ORDER BY m.created_at ASC, m.id ASC
    `
    )
    .all(chatId);
}

export function listMessagesForTree(chatId) {
  return db
    .prepare(
      `
      SELECT
        m.id,
        m.segment_id AS segmentId,
        m.role,
        m.content,
        m.created_at AS createdAt
      FROM messages m
      INNER JOIN segments s ON s.id = m.segment_id
      WHERE s.chat_id = ?
      ORDER BY m.created_at ASC, m.id ASC
    `
    )
    .all(chatId);
}
