import { db } from "./connection.js";

export function createMessage({ segmentId, role, content, thinking, createdAt }) {
  const result = db
    .prepare(
      `
      INSERT INTO messages (segment_id, role, content, thinking, created_at)
      VALUES (@segmentId, @role, @content, @thinking, @createdAt)
    `
    )
    .run({ segmentId, role, content, thinking: thinking || null, createdAt });

  return Number(result.lastInsertRowid);
}

export function listMessagesBySegment(segmentId) {
  return db
    .prepare(
      `
      SELECT
        id,
        segment_id AS segmentId,
        role,
        content,
        thinking,
        has_search AS hasSearch,
        search_items AS searchItems,
        created_at AS createdAt
      FROM messages
      WHERE segment_id = ?
      ORDER BY created_at ASC, id ASC
    `
    )
    .all(segmentId);
}

export function listLastMessagesBySegment(segmentId, limit) {
  return db
    .prepare(
      `
      SELECT id, segment_id AS segmentId, role, content, created_at AS createdAt
      FROM messages
      WHERE segment_id = ?
      ORDER BY created_at DESC, id DESC
      LIMIT ?
    `
    )
    .all(segmentId, limit)
    .reverse();
}

export function listLastMessagesBySegmentUntilId(segmentId, limit, maxMessageId) {
  return db
    .prepare(
      `
      SELECT id, segment_id AS segmentId, role, content, created_at AS createdAt
      FROM messages
      WHERE segment_id = ? AND id <= ?
      ORDER BY created_at DESC, id DESC
      LIMIT ?
    `
    )
    .all(segmentId, maxMessageId, limit)
    .reverse();
}

export function getLatestAssistantMessageId(segmentId) {
  const row = db
    .prepare(
      `
      SELECT id
      FROM messages
      WHERE segment_id = ? AND role = 'assistant'
      ORDER BY created_at DESC, id DESC
      LIMIT 1
    `
    )
    .get(segmentId);

  return row?.id || null;
}

export function setMessageSearchResults({ messageId, searchItems }) {
  const items =
    Array.isArray(searchItems) && searchItems.length > 0 ? JSON.stringify(searchItems) : null;

  db.prepare(
    `
      UPDATE messages
      SET has_search = CASE WHEN ? IS NOT NULL THEN 1 ELSE 0 END,
          search_items = ?
      WHERE id = ?
    `
  ).run(items, items, messageId);
}

export function listSearchItemsByMessageIds(messageIds) {
  if (!Array.isArray(messageIds) || messageIds.length === 0) {
    return [];
  }

  const placeholders = messageIds.map(() => "?").join(", ");

  return db
    .prepare(
      `
      SELECT id AS messageId, has_search AS hasSearch, search_items AS searchItems
      FROM messages
      WHERE id IN (${placeholders}) AND has_search = 1
    `
    )
    .all(...messageIds);
}

export function getAssistantMessageById(segmentId, messageId) {
  return (
    db
      .prepare(
        `
      SELECT id, segment_id AS segmentId, role, content, created_at AS createdAt
      FROM messages
      WHERE segment_id = ? AND id = ? AND role = 'assistant'
      LIMIT 1
    `
      )
      .get(segmentId, messageId) || null
  );
}

export function listRecentNodeMessageIds(segmentId, maxParentNodes) {
  if (!Number.isInteger(maxParentNodes) || maxParentNodes <= 0) {
    return [];
  }

  // 1. Get the most recent maxParentNodes assistant message IDs
  const assistantRows = db
    .prepare(
      `
      SELECT id
      FROM messages
      WHERE segment_id = ? AND role = 'assistant'
      ORDER BY created_at DESC, id DESC
      LIMIT ?
    `
    )
    .all(segmentId, maxParentNodes);

  if (assistantRows.length === 0) {
    return [];
  }

  const ids = new Set();

  // 2. For each assistant message, find its preceding user message
  for (const row of assistantRows) {
    ids.add(row.id);

    const userRow = db
      .prepare(
        `
        SELECT id
        FROM messages
        WHERE segment_id = ? AND role = 'user' AND id < ?
        ORDER BY id DESC
        LIMIT 1
      `
      )
      .get(segmentId, row.id);

    if (userRow) {
      ids.add(userRow.id);
    }
  }

  return Array.from(ids);
}

export function getFirstAssistantMessageId(segmentId) {
  const row = db
    .prepare(
      `
      SELECT id
      FROM messages
      WHERE segment_id = ? AND role = 'assistant'
      ORDER BY created_at ASC, id ASC
      LIMIT 1
    `
    )
    .get(segmentId);

  return row?.id || null;
}
