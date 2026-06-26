import { appConfig } from "../config/appConfig.js";
import { listAttachmentsByIds } from "../db/attachmentRepository.js";
import {
  listEmbeddingsByRecordIds,
  listExternalPdfMemoryByChat,
  upsertEmbeddings
} from "../db/memoryRepository.js";
import {
  listDocumentEmbeddingsByDocIds,
  listPdfDocumentsByChat,
  upsertDocumentEmbeddings
} from "../db/pdfDocumentRepository.js";
import { listParentLinksByChildSegmentId } from "../db/segmentRepository.js";
import { createEmbeddings, cosineSimilarity } from "./embeddingService.js";

function estimateTokens(text) {
  if (!text) {
    return 0;
  }
  return Math.max(1, Math.ceil(String(text).length / 4));
}

function parseJson(raw, fallback) {
  if (!raw) {
    return fallback;
  }
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function normalizeScore(value) {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(1, value));
}

function tokenize(content) {
  return String(content || "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

function keywordOverlapScore(queryTokens, contentTokens) {
  if (!queryTokens.length || !contentTokens.length) {
    return { ratio: 0, hits: 0 };
  }

  const contentSet = new Set(contentTokens);
  let hits = 0;
  for (const token of queryTokens) {
    if (contentSet.has(token)) {
      hits += 1;
    }
  }

  return {
    ratio: hits / Math.max(queryTokens.length, 1),
    hits
  };
}

function parseMeta(metaJson) {
  return parseJson(metaJson, {});
}

function parseKeywords(raw) {
  const parsed = parseJson(raw, []);
  return Array.isArray(parsed) ? parsed : [];
}

function buildVisibilityBounds(activeSegmentId) {
  const boundsBySegment = new Map();
  const queue = [{ segmentId: activeSegmentId, bound: Number.POSITIVE_INFINITY }];

  while (queue.length > 0) {
    const current = queue.shift();
    const existingBound = boundsBySegment.get(current.segmentId);
    if (existingBound !== undefined && existingBound >= current.bound) {
      continue;
    }

    boundsBySegment.set(current.segmentId, current.bound);
    const parents = listParentLinksByChildSegmentId(current.segmentId);
    for (const parentLink of parents) {
      const nextBound = parentLink.forkFromMessageId === null ? 0 : Number(parentLink.forkFromMessageId);
      queue.push({ segmentId: parentLink.parentSegmentId, bound: nextBound });
    }
  }

  return boundsBySegment;
}

function isVisibleByBound(record, bound) {
  if (bound === undefined) {
    return false;
  }

  if (!Number.isFinite(bound)) {
    return true;
  }

  if (!Number.isInteger(record.originMessageId)) {
    return false;
  }

  return record.originMessageId <= bound;
}

function computeRecencyScore(createdAt, newestTimestamp, oldestTimestamp) {
  const ts = Number(new Date(createdAt).getTime());
  if (!Number.isFinite(ts) || newestTimestamp <= oldestTimestamp) {
    return 0.5;
  }
  return (ts - oldestTimestamp) / (newestTimestamp - oldestTimestamp);
}

function extractExplicitDocReference(query) {
  const text = String(query || "").toLowerCase();

  const zhMatches = [
    { pattern: /第\s*一\s*篇|第一篇|第一个文章|第一个文章/, index: 1 },
    { pattern: /第\s*二\s*篇|第二篇|第二个文章/, index: 2 },
    { pattern: /第\s*三\s*篇|第三篇|第三个文章/, index: 3 },
    { pattern: /第\s*四\s*篇|第四篇|第四个文章/, index: 4 }
  ];

  for (const matcher of zhMatches) {
    if (matcher.pattern.test(text)) {
      return { docIndexInChat: matcher.index };
    }
  }

  const enMatch = text.match(/\b(first|second|third|fourth)\s+(paper|document|pdf)\b/);
  if (enMatch) {
    const map = { first: 1, second: 2, third: 3, fourth: 4 };
    return { docIndexInChat: map[enMatch[1]] || null };
  }

  return null;
}

async function ensureEmbeddingsForCandidates(candidates, embeddingConfig) {
  const recordIds = candidates.map((item) => item.id);
  const existing = listEmbeddingsByRecordIds({ recordIds, model: embeddingConfig.model });
  const byRecordId = new Map();

  for (const row of existing) {
    byRecordId.set(row.memoryRecordId, parseJson(row.embeddingJson, null));
  }

  const missing = candidates.filter((item) => !Array.isArray(byRecordId.get(item.id)));
  if (missing.length > 0) {
    const vectors = await createEmbeddings(missing.map((item) => item.content));
    const upsertRows = [];
    for (let index = 0; index < missing.length; index += 1) {
      const vector = vectors[index];
      if (!Array.isArray(vector) || vector.length === 0) {
        continue;
      }
      byRecordId.set(missing[index].id, vector);
      upsertRows.push({ memoryRecordId: missing[index].id, embedding: vector });
    }
    upsertEmbeddings({ model: embeddingConfig.model, rows: upsertRows });
  }

  return byRecordId;
}

async function ensureDocumentEmbeddings(documents, embeddingConfig) {
  const documentIds = documents.map((item) => item.id);
  const existing = listDocumentEmbeddingsByDocIds({ documentIds, model: embeddingConfig.model });
  const byDocumentId = new Map();

  for (const row of existing) {
    byDocumentId.set(row.documentId, parseJson(row.embeddingJson, null));
  }

  const missing = documents.filter((item) => !Array.isArray(byDocumentId.get(item.id)));
  if (missing.length > 0) {
    const vectors = await createEmbeddings(missing.map((item) => item.summary));
    const upsertRows = [];

    for (let index = 0; index < missing.length; index += 1) {
      const vector = vectors[index];
      if (!Array.isArray(vector) || vector.length === 0) {
        continue;
      }
      byDocumentId.set(missing[index].id, vector);
      upsertRows.push({ documentId: missing[index].id, embedding: vector });
    }

    upsertDocumentEmbeddings({ model: embeddingConfig.model, rows: upsertRows });
  }

  return byDocumentId;
}

function buildDocumentManifestLines(documents, maxManifestDocs) {
  return documents.slice(0, maxManifestDocs).map((doc) => {
    const summaryStatus = doc.summaryStatus || "ready";
    return `- [Doc ${doc.docIndexInChat}] docId=${doc.id} attachmentId=${doc.attachmentId} file=${doc.fileName} status=${summaryStatus}`;
  });
}

export async function buildExternalPdfContextMessages({
  chatId,
  activeSegmentId,
  userQuery,
  pendingAttachmentIds = [],
  excludedAttachmentIds = [],
  windowMessageIds = null,
  injectParents = true
}) {
  if (!appConfig.memory.externalPdf.enabled) {
    return [];
  }

  const retrievalConfig = appConfig.memory.externalPdf.retrieval;
  const docFirstConfig = retrievalConfig.docFirst || {
    enabled: true,
    docTopK: 2,
    chunksPerDoc: 4,
    injectManifest: true,
    injectDocSummary: true,
    maxManifestDocs: 8,
    docSummaryMaxTokensInPrompt: 600
  };

  if (!docFirstConfig.enabled) {
    return [];
  }

  const visibilityBounds = buildVisibilityBounds(activeSegmentId);
  const pendingSet = new Set(Array.isArray(pendingAttachmentIds) ? pendingAttachmentIds : []);
  const excludedSet = new Set(Array.isArray(excludedAttachmentIds) ? excludedAttachmentIds : []);

  const allDocuments = listPdfDocumentsByChat(chatId);
  const visibleDocuments = allDocuments.filter((document) => {
    if (excludedSet.has(document.attachmentId)) {
      return false;
    }
    if (pendingSet.has(document.attachmentId)) {
      return true;
    }
    const bound = visibilityBounds.get(document.segmentId);
    return isVisibleByBound(document, bound);
  });

  if (visibleDocuments.length === 0) {
    return [];
  }

  const explicitRef = extractExplicitDocReference(userQuery);
  const queryTokens = tokenize(userQuery);
  const embeddingConfig = retrievalConfig.embedding;

  let queryEmbedding = null;
  if (embeddingConfig.enabled) {
    const queryVectors = await createEmbeddings([userQuery]);
    queryEmbedding = Array.isArray(queryVectors[0]) ? queryVectors[0] : null;
  }

  const pendingAttachments = listAttachmentsByIds(Array.from(pendingSet));
  const pendingAttachmentSet = new Set(pendingAttachments.map((item) => item.id));

  const allRecords = listExternalPdfMemoryByChat(chatId);
  const visibleRecords = allRecords.filter((record) => {
    if (excludedSet.has(record.sourceRefId)) {
      return false;
    }
    if (pendingSet.has(record.sourceRefId)) {
      return true;
    }
    const bound = visibilityBounds.get(record.segmentId);
    return isVisibleByBound(record, bound);
  });

  // --- maxParentNodes window filtering ---
  // PDF attachments in current segment: only visible if originMessageId is within
  // the maxParentNodes window. Parent segment PDFs: gated by injectParents.
  const windowFilteredDocuments = visibleDocuments.filter((document) => {
    if (pendingSet.has(document.attachmentId)) return true;
    if (document.segmentId === activeSegmentId) {
      if (document.originMessageId === null) return true;
      if (windowMessageIds && windowMessageIds.has(document.originMessageId)) return true;
      return false;
    }
    return injectParents;
  });

  const windowFilteredRecords = visibleRecords.filter((record) => {
    if (excludedSet.has(record.sourceRefId)) return false;
    if (pendingSet.has(record.sourceRefId)) return true;
    if (record.segmentId === activeSegmentId) {
      if (record.originMessageId === null) return true;
      if (windowMessageIds && windowMessageIds.has(record.originMessageId)) return true;
      return false;
    }
    return injectParents;
  });

  if (windowFilteredDocuments.length === 0) {
    return [];
  }

  let documentEmbeddingsById = new Map();
  if (Array.isArray(queryEmbedding) && queryEmbedding.length > 0) {
    documentEmbeddingsById = await ensureDocumentEmbeddings(windowFilteredDocuments, embeddingConfig);
  }

  const docCandidates = windowFilteredDocuments.map((document) => {
    const summaryTokens = tokenize(document.summary || "");
    const summaryOverlap = keywordOverlapScore(queryTokens, summaryTokens);
    const keywordScore = summaryOverlap.hits > 0 ? summaryOverlap.ratio : 0;
    const keywords = parseKeywords(document.keywordsJson);
    const keywordHintHits = queryTokens.filter((token) => keywords.includes(token)).length;

    const docVector = documentEmbeddingsById.get(document.id);
    const vectorScore = Array.isArray(queryEmbedding) && Array.isArray(docVector)
      ? normalizeScore((cosineSimilarity(queryEmbedding, docVector) + 1) / 2)
      : 0;

    const recency = normalizeScore(computeRecencyScore(document.createdAt, Date.now(), Date.now() - 86_400_000));
    const attachmentPriority = pendingAttachmentSet.has(document.attachmentId) ? 1 : 0;
    const explicitDocMatch = explicitRef?.docIndexInChat && document.docIndexInChat === explicitRef.docIndexInChat ? 1 : 0;
    const fileNameMatch = queryTokens.some((token) => String(document.fileName || "").toLowerCase().includes(token)) ? 1 : 0;

    const finalScore =
      keywordScore * 0.28 +
      vectorScore * 0.38 +
      recency * 0.08 +
      attachmentPriority * 0.12 +
      explicitDocMatch * 0.1 +
      fileNameMatch * 0.04 +
      Math.min(1, keywordHintHits / 3) * 0.1;

    return {
      ...document,
      keywordScore,
      vectorScore,
      finalScore
    };
  });

  docCandidates.sort((left, right) => right.finalScore - left.finalScore);
  const selectedDocs = docCandidates.slice(0, Math.max(1, docFirstConfig.docTopK));
  const selectedDocIds = new Set(selectedDocs.map((item) => item.id));

  const selectedRecords = windowFilteredRecords.filter((record) => {
    const doc = selectedDocs.find((item) => item.attachmentId === record.sourceRefId);
    return Boolean(doc && selectedDocIds.has(doc.id));
  });

  const chunkEmbeddingById = embeddingConfig.enabled
    ? await ensureEmbeddingsForCandidates(selectedRecords, embeddingConfig)
    : new Map();

  const weights = retrievalConfig.rerank.weights;
  const scoredByDoc = new Map();

  for (const record of selectedRecords) {
    const doc = selectedDocs.find((item) => item.attachmentId === record.sourceRefId);
    if (!doc) {
      continue;
    }

    const overlap = keywordOverlapScore(queryTokens, tokenize(record.content));
    const keywordScore = overlap.ratio;
    const vector = chunkEmbeddingById.get(record.id);
    const vectorScore = Array.isArray(queryEmbedding) && Array.isArray(vector)
      ? normalizeScore((cosineSimilarity(queryEmbedding, vector) + 1) / 2)
      : 0;
    const recency = normalizeScore(computeRecencyScore(record.createdAt, Date.now(), Date.now() - 86_400_000));
    const attachmentPriority = pendingAttachmentSet.has(record.sourceRefId) ? 1 : 0;
    const pageDiversity = 1;

    const finalScore =
      keywordScore * weights.keyword +
      vectorScore * weights.vector +
      recency * weights.recency +
      attachmentPriority * weights.attachmentPriority +
      pageDiversity * weights.pageDiversity;

    const enriched = { ...record, finalScore };
    if (!scoredByDoc.has(doc.id)) {
      scoredByDoc.set(doc.id, []);
    }
    scoredByDoc.get(doc.id).push(enriched);
  }

  for (const [docId, rows] of scoredByDoc.entries()) {
    rows.sort((left, right) => right.finalScore - left.finalScore);
    scoredByDoc.set(docId, rows.slice(0, Math.max(1, docFirstConfig.chunksPerDoc)));
  }

  const budget = retrievalConfig.budget;
  const effectivePromptBudget = Math.min(budget.maxPromptTokens, budget.budgetHardCapTokens);
  let usedTokens = 0;
  let evidenceCount = 0;
  const contextMessages = [];

  if (docFirstConfig.injectManifest) {
    const lines = buildDocumentManifestLines(windowFilteredDocuments, docFirstConfig.maxManifestDocs);
    const manifestText = `Document Manifest (visible external PDFs):\n${lines.join("\n")}`;
    contextMessages.push({ role: "system", content: manifestText });
    usedTokens += estimateTokens(manifestText);
  }

  for (const doc of selectedDocs) {
    if (docFirstConfig.injectDocSummary) {
      const summaryRaw = String(doc.summary || "").slice(0, docFirstConfig.summaryCharBudget || 8000);
      const summaryText = `[External PDF Summary][docId=${doc.id}][attachmentId=${doc.attachmentId}][file=${doc.fileName}][docIndex=${doc.docIndexInChat}] ${summaryRaw}`;
      const summaryTokens = Math.min(
        estimateTokens(summaryText),
        docFirstConfig.docSummaryMaxTokensInPrompt || 600
      );
      if (usedTokens + summaryTokens <= effectivePromptBudget) {
        contextMessages.push({ role: "system", content: summaryText });
        usedTokens += summaryTokens;
      }
    }

    const rows = scoredByDoc.get(doc.id) || [];
    for (const row of rows) {
      const meta = parseMeta(row.metaJson);
      const page = Number.isInteger(meta.pageNumber) ? meta.pageNumber : "?";
      const chunk = Number.isInteger(meta.chunkIndex) ? meta.chunkIndex : "?";
      const evidenceText = `[External PDF Evidence][docId=${doc.id}][attachmentId=${row.sourceRefId}][file=${doc.fileName}][page=${page}][chunk=${chunk}] ${row.content}`;
      const cost = Number.isInteger(row.tokenEstimate) ? row.tokenEstimate : estimateTokens(row.content);

      if (evidenceCount >= budget.maxChunksPerTurn) {
        break;
      }
      if (usedTokens + cost > effectivePromptBudget) {
        continue;
      }

      contextMessages.push({ role: "system", content: evidenceText });
      usedTokens += cost;
      evidenceCount += 1;
    }
  }

  return contextMessages;
}
