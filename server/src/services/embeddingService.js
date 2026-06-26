import { appConfig } from "../config/appConfig.js";

const EMBEDDING_PROMPT_CHAR_LIMIT = 4000;

function sanitizePrompt(text) {
  return String(text || "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function buildPromptVariants(text) {
  if (!text) {
    return [];
  }

  const variants = [text];
  if (text.length > EMBEDDING_PROMPT_CHAR_LIMIT) {
    variants.push(text.slice(0, EMBEDDING_PROMPT_CHAR_LIMIT));
  }
  if (text.length > 1200) {
    variants.push(text.slice(0, 1200));
  }

  return Array.from(new Set(variants));
}

function isNaNEncodingFailure(errorMessage) {
  const normalized = String(errorMessage || "").toLowerCase();
  return normalized.includes("unsupported value: nan") || normalized.includes("failed to encode response");
}

async function requestEmbedding({ baseUrl, model, prompt }) {
  const response = await fetch(`${baseUrl}/api/embeddings`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model,
      prompt
    })
  });

  if (!response.ok) {
    const details = await response.text().catch(() => "");
    throw new Error(`Ollama embedding request failed (${response.status}): ${details || response.statusText}`);
  }

  const payload = await response.json();
  const vector = Array.isArray(payload?.embedding) ? payload.embedding : [];
  if (!vector.length || vector.some((value) => !Number.isFinite(value))) {
    throw new Error("Ollama embedding response contains invalid numeric values");
  }

  return vector;
}

function normalizeVector(raw) {
  if (raw.length === 0) {
    return raw;
  }

  if (raw.some((value) => !Number.isFinite(value))) {
    return [];
  }

  const norm = Math.sqrt(raw.reduce((sum, value) => sum + value * value, 0));
  if (norm <= 0) {
    return raw;
  }

  return raw.map((value) => value / norm);
}

export async function createEmbeddings(texts) {
  if (!Array.isArray(texts) || texts.length === 0) {
    return [];
  }

  const embeddingConfig = appConfig.memory.externalPdf.retrieval.embedding;
  if (!embeddingConfig.enabled || embeddingConfig.provider !== "ollama") {
    return [];
  }

  const baseUrl = String(embeddingConfig.baseUrl || "http://127.0.0.1:11434").replace(/\/$/, "");
  const model = embeddingConfig.model;
  const vectors = [];

  for (const text of texts) {
    const sanitized = sanitizePrompt(text);
    const variants = buildPromptVariants(sanitized);

    if (!variants.length) {
      vectors.push([]);
      continue;
    }

    let resolvedVector = null;
    let lastError = null;
    for (const variant of variants) {
      try {
        resolvedVector = await requestEmbedding({ baseUrl, model, prompt: variant });
        break;
      } catch (error) {
        lastError = error;
        if (!isNaNEncodingFailure(error?.message)) {
          continue;
        }
      }
    }

    if (!resolvedVector) {
      console.warn(`[embedding] skipped one text due to embedding failure: ${lastError?.message || "unknown"}`);
      vectors.push([]);
      continue;
    }

    vectors.push(normalizeVector(resolvedVector));
  }

  return vectors;
}

export function cosineSimilarity(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length === 0 || right.length === 0 || left.length !== right.length) {
    return 0;
  }

  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (let index = 0; index < left.length; index += 1) {
    dot += left[index] * right[index];
    leftNorm += left[index] * left[index];
    rightNorm += right[index] * right[index];
  }

  if (leftNorm <= 0 || rightNorm <= 0) {
    return 0;
  }

  return dot / (Math.sqrt(leftNorm) * Math.sqrt(rightNorm));
}
