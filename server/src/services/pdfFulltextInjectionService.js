import { appConfig } from "../config/appConfig.js";
import { listAttachmentChunksByAttachmentIds } from "../db/memoryRepository.js";

function estimateTokens(text) {
  return Math.max(1, Math.ceil(String(text || "").length / 4));
}

function compactText(text) {
  return String(text || "")
    .replace(/\r\n/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ")
    .replace(/[ \t]+/g, " ")
    .trim();
}

function groupChunksByAttachment(chunks) {
  const byAttachment = new Map();
  for (const chunk of chunks) {
    if (!byAttachment.has(chunk.attachmentId)) {
      byAttachment.set(chunk.attachmentId, []);
    }
    byAttachment.get(chunk.attachmentId).push(chunk);
  }
  return byAttachment;
}

function buildFulltextForAttachment(chunks, injectPageMarkers) {
  if (!chunks.length) {
    return "";
  }

  const lines = [];
  let currentPage = null;
  for (const chunk of chunks) {
    if (injectPageMarkers && chunk.pageNumber !== currentPage) {
      currentPage = chunk.pageNumber;
      lines.push(`--- Page ${currentPage} ---`);
    }
    lines.push(compactText(chunk.content));
  }

  return lines.filter(Boolean).join("\n");
}

export function buildFirstTurnPdfFulltextContext({
  pendingPdfAttachments,
  userQuery,
  contextMessages,
  historicalExternalMessages
}) {
  const config = appConfig.memory.externalPdf.firstTurnFulltext;
  if (!config.enabled) {
    return {
      enabled: false,
      messages: [],
      persistedRecords: [],
      excludedAttachmentIds: []
    };
  }

  const pending = Array.isArray(pendingPdfAttachments) ? pendingPdfAttachments : [];
  const directTargets = pending.filter((item) => item.type === "pdf" && item.status === "processed");
  if (directTargets.length === 0) {
    return {
      enabled: false,
      messages: [],
      persistedRecords: [],
      excludedAttachmentIds: []
    };
  }

  const selectedAttachments = directTargets.slice(0, config.maxDocsPerTurn);
  const attachmentIds = selectedAttachments.map((item) => item.id);
  const chunks = listAttachmentChunksByAttachmentIds(attachmentIds);
  const byAttachment = groupChunksByAttachment(chunks);

  const manifestLines = selectedAttachments.map((item, index) => {
    const attachmentChunks = byAttachment.get(item.id) || [];
    const pageCount = new Set(attachmentChunks.map((chunk) => chunk.pageNumber)).size;
    return `- [Fulltext Doc ${index + 1}] attachmentId=${item.id} file=${item.originalName} pages=${pageCount}`;
  });

  const messages = [];
  const persistedRecords = [];

  if (manifestLines.length > 0) {
    const manifestContent = `Fulltext Manifest (current-turn attachments):\n${manifestLines.join("\n")}`;
    messages.push({ role: "system", content: manifestContent });
    persistedRecords.push(`[Injected Fulltext Manifest]\n${manifestContent}`);
  }

  for (const attachment of selectedAttachments) {
    const fulltext = buildFulltextForAttachment(byAttachment.get(attachment.id) || [], config.injectPageMarkers);
    if (!fulltext) {
      continue;
    }
    const content = `[External PDF Fulltext][attachmentId=${attachment.id}][file=${attachment.originalName}]\n${fulltext}`;
    messages.push({ role: "system", content });
    persistedRecords.push(`[Injected Fulltext][attachmentId=${attachment.id}][file=${attachment.originalName}]\n${fulltext}`);
  }

  const baseTokens = [
    ...(Array.isArray(contextMessages) ? contextMessages : []),
    ...(Array.isArray(historicalExternalMessages) ? historicalExternalMessages : []),
    { role: "user", content: String(userQuery || "") }
  ].reduce((sum, message) => sum + estimateTokens(message.content), 0);

  const fulltextTokens = messages.reduce((sum, message) => sum + estimateTokens(message.content), 0);
  const estimatedTotal = baseTokens + fulltextTokens + config.reserveResponseTokens;

  if (config.failOnTokenLimit && estimatedTotal > config.maxPromptTokens) {
    const error = new Error(
      `PDF fulltext injection exceeds configured token window (${estimatedTotal} > ${config.maxPromptTokens})`
    );
    error.statusCode = 400;
    error.code = "PDF_FULLTEXT_TOKEN_LIMIT_EXCEEDED";
    throw error;
  }

  return {
    enabled: true,
    messages,
    persistedRecords,
    excludedAttachmentIds: attachmentIds
  };
}
