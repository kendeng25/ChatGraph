import { db } from "./connection.js";

export const DEFAULT_SESSION_ID = "default";

export function getSessionState(sessionId = DEFAULT_SESSION_ID) {
  return (
    db
      .prepare(
        `
      SELECT
        session_id AS sessionId,
        active_chat_id AS activeChatId,
        active_segment_id AS activeSegmentId,
        created_at AS createdAt,
        updated_at AS updatedAt
      FROM session_state
      WHERE session_id = ?
    `
      )
      .get(sessionId) || null
  );
}

export function upsertSessionState({
  sessionId = DEFAULT_SESSION_ID,
  activeChatId,
  activeSegmentId,
  createdAt,
  updatedAt
}) {
  db.prepare(
    `
      INSERT INTO session_state (session_id, active_chat_id, active_segment_id, created_at, updated_at)
      VALUES (@sessionId, @activeChatId, @activeSegmentId, @createdAt, @updatedAt)
      ON CONFLICT(session_id)
      DO UPDATE SET
        active_chat_id = excluded.active_chat_id,
        active_segment_id = excluded.active_segment_id,
        updated_at = excluded.updated_at
    `
  ).run({
    sessionId,
    activeChatId,
    activeSegmentId,
    createdAt,
    updatedAt
  });
}
