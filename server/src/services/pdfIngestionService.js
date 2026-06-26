import pdfParse from "pdf-parse";
import {
  createAttachmentChunks,
  createExternalPdfMemoryRecords,
  setOriginMessageForAttachmentMemory
} from "../db/memoryRepository.js";
import {
  createPdfDocument,
  setOriginMessageForPdfDocument,
  upsertDocumentEmbeddings
} from "../db/pdfDocumentRepository.js";
import { createEmbeddings } from "./embeddingService.js";
import { appConfig } from "../config/appConfig.js";

function normalizeText(raw) {
  return String(raw || "")
    .replace(/\r\n/g, "\n")
    .replace(/[\t\f\v]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function estimateTokens(text) {
  return Math.max(1, Math.ceil(String(text || "").length / 4));
}

function chunkPageText(pageText, pageNumber, targetChars = 900) {
  const normalized = normalizeText(pageText);
  if (!normalized) {
    return [];
  }

  const chunks = [];
  let chunkIndex = 1;
  for (let cursor = 0; cursor < normalized.length; cursor += targetChars) {
    const slice = normalized.slice(cursor, cursor + targetChars).trim();
    if (!slice) {
      continue;
    }
    chunks.push({
      pageNumber,
      chunkIndex,
      content: slice,
      tokenEstimate: estimateTokens(slice)
    });
    chunkIndex += 1;
  }

  return chunks;
}

function deriveKeywords(chunks, limit = 10) {
  const stopwords = new Set([
    "the",
    "and",
    "for",
    "that",
    "with",
    "this",
    "from",
    "are",
    "was",
    "were",
    "been",
    "have",
    "has",
    "had",
    "you",
    "your",
    "into",
    "about",
    "using",
    "their",
    "there",
    "than",
    "then",
    "which",
    "while",
    "where",
    "when",
    "what",
    "can",
    "may",
    "might",
    "within"
  ]);

  const frequencies = new Map();
  const corpus = chunks.map((item) => item.content).join(" ").toLowerCase();
  const tokens = corpus.split(/[^\p{L}\p{N}]+/u).filter(Boolean);

  for (const token of tokens) {
    if (token.length < 3 || stopwords.has(token)) {
      continue;
    }
    frequencies.set(token, (frequencies.get(token) || 0) + 1);
  }

  return [...frequencies.entries()]
    .sort((left, right) => right[1] - left[1])
    .slice(0, limit)
    .map(([token]) => token);
}

function buildDocumentSummary({ chunks, fileName }) {
  if (!chunks.length) {
    return `Document ${fileName} contains no extractable text content.`;
  }

  const excerptCount = Math.min(6, chunks.length);
  const selected = [];
  const step = Math.max(1, Math.floor(chunks.length / excerptCount));

  for (let index = 0; index < chunks.length && selected.length < excerptCount; index += step) {
    selected.push(chunks[index]);
  }

  const bullets = selected
    .map((item) => `- p${item.pageNumber} c${item.chunkIndex}: ${item.content.slice(0, 200).trim()}`)
    .join("\n");

  return [
    `Document: ${fileName}`,
    `Pages extracted: ${new Set(chunks.map((item) => item.pageNumber)).size}`,
    "Representative excerpts:",
    bullets
  ].join("\n");
}

export async function ingestPdfAttachment({ attachment, fileBuffer, chatId, segmentId }) {
  const pages = [];
  let currentPage = 0;
  const parsed = await pdfParse(fileBuffer, {
    pagerender: async (pageData) => {
      currentPage += 1;
      const textContent = await pageData.getTextContent();
      const text = textContent.items.map((item) => item.str).join(" ");
      pages.push({ pageNumber: currentPage, text });
      return text;
    }
  });

  if (pages.length === 0 && parsed?.text) {
    pages.push({ pageNumber: 1, text: parsed.text });
  }

  const chunks = [];
  for (const page of pages) {
    chunks.push(...chunkPageText(page.text, page.pageNumber));
  }

  createAttachmentChunks({
    attachmentId: attachment.id,
    chunks
  });

  createExternalPdfMemoryRecords({
    chatId,
    segmentId,
    attachmentId: attachment.id,
    chunks,
    originMessageId: null,
    fileName: attachment.originalName,
    sha256: attachment.sha256
  });

  const summary = buildDocumentSummary({ chunks, fileName: attachment.originalName });
  const keywords = deriveKeywords(chunks);
  const document = createPdfDocument({
    attachmentId: attachment.id,
    chatId,
    segmentId,
    fileName: attachment.originalName,
    summary,
    keywords,
    summaryStatus: "ready",
    summaryError: null
  });

  const embeddingConfig = appConfig.memory.externalPdf.retrieval.embedding;
  if (embeddingConfig.enabled) {
    try {
      const [vector] = await createEmbeddings([summary]);
      if (Array.isArray(vector) && vector.length > 0) {
        upsertDocumentEmbeddings({
          model: embeddingConfig.model,
          rows: [
            {
              documentId: document.id,
              embedding: vector
            }
          ]
        });
      }
    } catch (error) {
      console.warn(`[pdf-ingestion] document embedding skipped: ${error.message}`);
    }
  }

  return {
    pageCount: pages.length,
    chunkCount: chunks.length
  };
}

export function linkPdfMemoryToMessage({ attachmentId, messageId }) {
  setOriginMessageForAttachmentMemory({ attachmentId, messageId });
  setOriginMessageForPdfDocument({ attachmentId, messageId });
}
