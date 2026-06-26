import crypto from "crypto";
import { db } from "./connection.js";

function nowIso() {
  return new Date().toISOString();
}

export function createAttachmentChunks({ attachmentId, chunks }) {
  if (!Array.isArray(chunks) || chunks.length === 0) {
    return;
  }

  const insert = db.prepare(
    `
      INSERT INTO attachment_chunks (
        id,
        attachment_id,
        page_number,
        chunk_index,
        content,
        token_estimate,
        created_at
      ) VALUES (
        @id,
        @attachmentId,
        @pageNumber,
        @chunkIndex,
        @content,
        @tokenEstimate,
        @createdAt
      )
    `
  );

  const writeMany = db.transaction((items) => {
    for (const item of items) {
      insert.run({
        id: `ch-${crypto.randomUUID()}`,
        attachmentId,
        pageNumber: item.pageNumber,
        chunkIndex: item.chunkIndex,
        content: item.content,
        tokenEstimate: item.tokenEstimate,
        createdAt: nowIso()
      });
    }
  });

  writeMany(chunks);
}

export function createExternalPdfMemoryRecords({
  chatId,
  segmentId,
  attachmentId,
  chunks,
  originMessageId = null,
  fileName,
  sha256
}) {
  if (!Array.isArray(chunks) || chunks.length === 0) {
    return [];
  }

  const insert = db.prepare(
    `
      INSERT INTO memory_records (
        id,
        chat_id,
        segment_id,
        source_type,
        source_ref_id,
        origin_message_id,
        label,
        content,
        token_estimate,
        meta_json,
        created_at
      ) VALUES (
        @id,
        @chatId,
        @segmentId,
        'external_pdf',
        @sourceRefId,
        @originMessageId,
        @label,
        @content,
        @tokenEstimate,
        @metaJson,
        @createdAt
      )
    `
  );

  const ids = [];
  const writeMany = db.transaction((items) => {
    for (const item of items) {
      const id = `mem-${crypto.randomUUID()}`;
      const meta = {
        originalName: fileName,
        pageNumber: item.pageNumber,
        chunkIndex: item.chunkIndex,
        sha256
      };

      insert.run({
        id,
        chatId,
        segmentId,
        sourceRefId: attachmentId,
        originMessageId,
        label: `${fileName} p${item.pageNumber} c${item.chunkIndex}`,
        content: item.content,
        tokenEstimate: item.tokenEstimate,
        metaJson: JSON.stringify(meta),
        createdAt: nowIso()
      });
      ids.push(id);
    }
  });

  writeMany(chunks);
  return ids;
}

export function setOriginMessageForAttachmentMemory({ attachmentId, messageId }) {
  db.prepare(
    `
      UPDATE memory_records
      SET origin_message_id = ?
      WHERE source_type = 'external_pdf' AND source_ref_id = ?
    `
  ).run(messageId, attachmentId);
}

export function listExternalPdfMemoryByChat(chatId) {
  return db
    .prepare(
      `
        SELECT
          id,
          chat_id AS chatId,
          segment_id AS segmentId,
          source_ref_id AS sourceRefId,
          origin_message_id AS originMessageId,
          label,
          content,
          token_estimate AS tokenEstimate,
          meta_json AS metaJson,
          created_at AS createdAt
        FROM memory_records
        WHERE chat_id = ? AND source_type = 'external_pdf'
      `
    )
    .all(chatId);
}

export function listEmbeddingsByRecordIds({ recordIds, model }) {
  if (!Array.isArray(recordIds) || recordIds.length === 0) {
    return [];
  }

  const placeholders = recordIds.map(() => "?").join(", ");
  return db
    .prepare(
      `
        SELECT
          memory_record_id AS memoryRecordId,
          embedding_json AS embeddingJson
        FROM memory_record_embeddings
        WHERE model = ?
          AND memory_record_id IN (${placeholders})
      `
    )
    .all(model, ...recordIds);
}

export function upsertEmbeddings({ model, rows }) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return;
  }

  const statement = db.prepare(
    `
      INSERT INTO memory_record_embeddings (
        id,
        memory_record_id,
        model,
        embedding_json,
        created_at,
        updated_at
      ) VALUES (
        @id,
        @memoryRecordId,
        @model,
        @embeddingJson,
        @createdAt,
        @updatedAt
      )
      ON CONFLICT(memory_record_id, model)
      DO UPDATE SET
        embedding_json = excluded.embedding_json,
        updated_at = excluded.updated_at
    `
  );

  const writeMany = db.transaction((items) => {
    const now = nowIso();
    for (const item of items) {
      statement.run({
        id: `emb-${crypto.randomUUID()}`,
        memoryRecordId: item.memoryRecordId,
        model,
        embeddingJson: JSON.stringify(item.embedding),
        createdAt: now,
        updatedAt: now
      });
    }
  });

  writeMany(rows);
}

export function listAttachmentChunksByAttachmentIds(attachmentIds) {
  if (!Array.isArray(attachmentIds) || attachmentIds.length === 0) {
    return [];
  }

  const placeholders = attachmentIds.map(() => "?").join(", ");
  return db
    .prepare(
      `
        SELECT
          id,
          attachment_id AS attachmentId,
          page_number AS pageNumber,
          chunk_index AS chunkIndex,
          content,
          token_estimate AS tokenEstimate,
          created_at AS createdAt
        FROM attachment_chunks
        WHERE attachment_id IN (${placeholders})
        ORDER BY attachment_id ASC, page_number ASC, chunk_index ASC
      `
    )
    .all(...attachmentIds);
}
