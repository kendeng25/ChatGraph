import { db } from "./connection.js";

export function createChat({ id, name, rootSegmentId, activeSegmentId, createdAt, updatedAt }) {
  db.prepare(
    `
      INSERT INTO chats (id, name, root_segment_id, active_segment_id, created_at, updated_at)
      VALUES (@id, @name, @rootSegmentId, @activeSegmentId, @createdAt, @updatedAt)
    `
  ).run({ id, name, rootSegmentId, activeSegmentId, createdAt, updatedAt });
}

export function listChats() {
  return db
    .prepare(
      `
      SELECT
        id,
        name,
        root_segment_id AS rootSegmentId,
        active_segment_id AS activeSegmentId,
        created_at AS createdAt,
        updated_at AS updatedAt
      FROM chats
      ORDER BY created_at ASC
    `
    )
    .all();
}

export function getChatById(chatId) {
  return (
    db
      .prepare(
        `
      SELECT
        id,
        name,
        root_segment_id AS rootSegmentId,
        active_segment_id AS activeSegmentId,
        created_at AS createdAt,
        updated_at AS updatedAt
      FROM chats
      WHERE id = ?
    `
      )
      .get(chatId) || null
  );
}

export function getFirstChat() {
  return (
    db
      .prepare(
        `
      SELECT
        id,
        name,
        root_segment_id AS rootSegmentId,
        active_segment_id AS activeSegmentId,
        created_at AS createdAt,
        updated_at AS updatedAt
      FROM chats
      ORDER BY created_at ASC
      LIMIT 1
    `
      )
      .get() || null
  );
}

export function updateChatActiveSegment(chatId, activeSegmentId) {
  db.prepare(
    `
      UPDATE chats
      SET active_segment_id = ?, updated_at = ?
      WHERE id = ?
    `
  ).run(activeSegmentId, new Date().toISOString(), chatId);
}

export function deleteChatById(chatId) {
  db.prepare("DELETE FROM chats WHERE id = ?").run(chatId);
}
