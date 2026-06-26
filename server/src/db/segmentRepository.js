import { db } from "./connection.js";

export function createSegment({ id, chatId, type, label, summary = null, createdAt, createdBy }) {
  db.prepare(
    `
      INSERT INTO segments (id, chat_id, type, label, summary, created_at, created_by)
      VALUES (@id, @chatId, @type, @label, @summary, @createdAt, @createdBy)
    `
  ).run({ id, chatId, type, label, summary, createdAt, createdBy });
}

export function updateSegmentType(id, type) {
  db.prepare("UPDATE segments SET type = ? WHERE id = ?").run(type, id);
}

export function updateSegmentLabel(id, label) {
  db.prepare("UPDATE segments SET label = ? WHERE id = ?").run(label, id);
}

export function getSegmentById(id) {
  return (
    db
      .prepare(
        `
      SELECT id, chat_id AS chatId, type, label, summary, created_at AS createdAt, created_by AS createdBy
      FROM segments
      WHERE id = ?
    `
      )
      .get(id) || null
  );
}

export function getSegmentByLabelInChat(chatId, label) {
  return (
    db
      .prepare(
        `
      SELECT id, chat_id AS chatId, type, label, summary, created_at AS createdAt, created_by AS createdBy
      FROM segments
      WHERE chat_id = ? AND LOWER(label) = LOWER(?)
      LIMIT 1
    `
      )
      .get(chatId, label) || null
  );
}

export function listSegmentsByChat(chatId) {
  return db
    .prepare(
      `
      SELECT
        s.id,
        s.chat_id AS chatId,
        s.type,
        s.label,
        s.summary,
        s.created_at AS createdAt,
        s.created_by AS createdBy,
        COUNT(m.id) AS messageCount
      FROM segments s
      LEFT JOIN messages m ON m.segment_id = s.id
      WHERE s.chat_id = ?
      GROUP BY s.id, s.chat_id, s.type, s.label, s.summary, s.created_at, s.created_by
      ORDER BY s.created_at ASC
    `
    )
    .all(chatId);
}

export function createSegmentLink({ parentSegmentId, childSegmentId, createdAt, forkFromMessageId = null }) {
  db.prepare(
    `
      INSERT INTO segment_links (parent_segment_id, child_segment_id, created_at, fork_from_message_id)
      VALUES (@parentSegmentId, @childSegmentId, @createdAt, @forkFromMessageId)
    `
  ).run({ parentSegmentId, childSegmentId, createdAt, forkFromMessageId });
}

export function getParentSegmentIds(childSegmentId) {
  return db
    .prepare(
      `
      SELECT parent_segment_id AS parentSegmentId
      FROM segment_links
      WHERE child_segment_id = ?
      ORDER BY created_at ASC
    `
    )
    .all(childSegmentId)
    .map((row) => row.parentSegmentId);
}

export function listParentLinksByChildSegmentId(childSegmentId) {
  return db
    .prepare(
      `
      SELECT
        parent_segment_id AS parentSegmentId,
        child_segment_id AS childSegmentId,
        fork_from_message_id AS forkFromMessageId,
        created_at AS createdAt
      FROM segment_links
      WHERE child_segment_id = ?
      ORDER BY created_at ASC
    `
    )
    .all(childSegmentId);
}

export function belongsToChat(segmentId, chatId) {
  const row = db
    .prepare("SELECT 1 AS ok FROM segments WHERE id = ? AND chat_id = ? LIMIT 1")
    .get(segmentId, chatId);

  return Boolean(row?.ok);
}

export function getChildSegmentIds(parentSegmentId) {
  return db
    .prepare(
      `
      SELECT child_segment_id AS childSegmentId
      FROM segment_links
      WHERE parent_segment_id = ?
      ORDER BY created_at ASC
    `
    )
    .all(parentSegmentId)
    .map((row) => row.childSegmentId);
}

export function getFirstParentSegmentId(childSegmentId) {
  const row = db
    .prepare(
      `
      SELECT parent_segment_id AS parentSegmentId
      FROM segment_links
      WHERE child_segment_id = ?
      ORDER BY created_at ASC
      LIMIT 1
    `
    )
    .get(childSegmentId);

  return row?.parentSegmentId || null;
}

export function getFirstParentLink(childSegmentId) {
  return (
    db
      .prepare(
        `
      SELECT
        parent_segment_id AS parentSegmentId,
        fork_from_message_id AS forkFromMessageId
      FROM segment_links
      WHERE child_segment_id = ?
      ORDER BY created_at ASC
      LIMIT 1
    `
      )
      .get(childSegmentId) || null
  );
}

export function getParentLink(parentSegmentId, childSegmentId) {
  return (
    db
      .prepare(
        `
      SELECT
        parent_segment_id AS parentSegmentId,
        child_segment_id AS childSegmentId,
        fork_from_message_id AS forkFromMessageId
      FROM segment_links
      WHERE parent_segment_id = ? AND child_segment_id = ?
      LIMIT 1
    `
      )
      .get(parentSegmentId, childSegmentId) || null
  );
}
