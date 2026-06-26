import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "../../../");
const configPath = path.join(rootDir, "config.json");

if (!fs.existsSync(configPath)) {
  throw new Error("Missing required config file: config.json");
}

const rawConfig = fs.readFileSync(configPath, "utf-8");
const parsedConfig = JSON.parse(rawConfig);

if (!parsedConfig?.llm?.defaultModel || typeof parsedConfig.llm.defaultModel !== "string") {
  throw new Error("Invalid config.json: llm.defaultModel must be a non-empty string");
}

if (!parsedConfig?.llm?.defaultProvider || typeof parsedConfig.llm.defaultProvider !== "string") {
  throw new Error("Invalid config.json: llm.defaultProvider must be a non-empty string");
}

const supportedProviders = new Set(["openrouter", "lingya"]);

if (!supportedProviders.has(parsedConfig.llm.defaultProvider)) {
  throw new Error("Invalid config.json: llm.defaultProvider must be one of 'openrouter' or 'lingya'");
}

if (
  parsedConfig?.segment?.defaultLabelPrefix !== undefined &&
  (typeof parsedConfig.segment.defaultLabelPrefix !== "string" ||
    parsedConfig.segment.defaultLabelPrefix.trim().length === 0)
) {
  throw new Error("Invalid config.json: segment.defaultLabelPrefix must be a non-empty string");
}

if (
  parsedConfig?.context?.lastNMessages !== undefined &&
  (!Number.isInteger(parsedConfig.context.lastNMessages) || parsedConfig.context.lastNMessages <= 0)
) {
  throw new Error("Invalid config.json: context.lastNMessages must be a positive integer");
}

if (
  parsedConfig?.context?.maxParentNodes !== undefined &&
  (!Number.isInteger(parsedConfig.context.maxParentNodes) || parsedConfig.context.maxParentNodes < 0)
) {
  throw new Error("Invalid config.json: context.maxParentNodes must be a non-negative integer");
}

const configuredPort = parsedConfig?.server?.port;
if (configuredPort !== undefined && (!Number.isInteger(configuredPort) || configuredPort <= 0)) {
  throw new Error("Invalid config.json: server.port must be a positive integer when provided");
}

const pdfConfig = parsedConfig?.attachments?.pdf || {};
if (pdfConfig.enabled !== undefined && typeof pdfConfig.enabled !== "boolean") {
  throw new Error("Invalid config.json: attachments.pdf.enabled must be boolean when provided");
}

if (pdfConfig.maxSizeMB !== undefined && (!Number.isInteger(pdfConfig.maxSizeMB) || pdfConfig.maxSizeMB <= 0)) {
  throw new Error("Invalid config.json: attachments.pdf.maxSizeMB must be a positive integer when provided");
}

const externalPdfConfig = parsedConfig?.memory?.externalPdf || {};
if (externalPdfConfig.enabled !== undefined && typeof externalPdfConfig.enabled !== "boolean") {
  throw new Error("Invalid config.json: memory.externalPdf.enabled must be boolean when provided");
}

const retrievalConfig = externalPdfConfig.retrieval || {};
const embeddingConfig = retrievalConfig.embedding || {};

if (embeddingConfig.provider !== undefined && !["ollama"].includes(embeddingConfig.provider)) {
  throw new Error("Invalid config.json: memory.externalPdf.retrieval.embedding.provider must be 'ollama'");
}

if (embeddingConfig.model !== undefined && (typeof embeddingConfig.model !== "string" || !embeddingConfig.model.trim())) {
  throw new Error("Invalid config.json: memory.externalPdf.retrieval.embedding.model must be a non-empty string");
}

if (embeddingConfig.baseUrl !== undefined && (typeof embeddingConfig.baseUrl !== "string" || !embeddingConfig.baseUrl.trim())) {
  throw new Error("Invalid config.json: memory.externalPdf.retrieval.embedding.baseUrl must be a non-empty string");
}

const budgetConfig = retrievalConfig.budget || {};
for (const [key, value] of Object.entries(budgetConfig)) {
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`Invalid config.json: memory.externalPdf.retrieval.budget.${key} must be a positive integer`);
  }
}

const docFirstConfig = retrievalConfig.docFirst || {};
for (const [key, value] of Object.entries(docFirstConfig)) {
  if (["enabled", "injectManifest", "injectDocSummary", "summaryFallbackEnabled"].includes(key)) {
    if (typeof value !== "boolean") {
      throw new Error(`Invalid config.json: memory.externalPdf.retrieval.docFirst.${key} must be boolean`);
    }
  }

  if (["docTopK", "chunksPerDoc", "maxManifestDocs", "summaryCharBudget", "docSummaryMaxTokensInPrompt"].includes(key)) {
    if (!Number.isInteger(value) || value <= 0) {
      throw new Error(`Invalid config.json: memory.externalPdf.retrieval.docFirst.${key} must be a positive integer`);
    }
  }
}

const rerankWeights = retrievalConfig?.rerank?.weights || {};
for (const [key, value] of Object.entries(rerankWeights)) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error(`Invalid config.json: memory.externalPdf.retrieval.rerank.weights.${key} must be a non-negative number`);
  }
}

const firstTurnFulltextConfig = externalPdfConfig.firstTurnFulltext || {};
for (const [key, value] of Object.entries(firstTurnFulltextConfig)) {
  if (["enabled", "preferFulltextOverRetrieval", "injectPageMarkers", "failOnTokenLimit"].includes(key)) {
    if (typeof value !== "boolean") {
      throw new Error(`Invalid config.json: memory.externalPdf.firstTurnFulltext.${key} must be boolean`);
    }
  }

  if (["maxPromptTokens", "maxDocsPerTurn", "reserveResponseTokens"].includes(key)) {
    if (!Number.isInteger(value) || value <= 0) {
      throw new Error(`Invalid config.json: memory.externalPdf.firstTurnFulltext.${key} must be a positive integer`);
    }
  }
}

export const appConfig = {
  llm: {
    defaultProvider: parsedConfig.llm.defaultProvider,
    defaultModel: parsedConfig.llm.defaultModel
  },
  segment: {
    defaultLabelPrefix: parsedConfig?.segment?.defaultLabelPrefix || "Branch"
  },
  context: {
    lastNMessages: parsedConfig?.context?.lastNMessages || 6,
    maxParentNodes: parsedConfig?.context?.maxParentNodes ?? 2
  },
  server: {
    port: configuredPort || 3001
  },
  attachments: {
    pdf: {
      enabled: pdfConfig.enabled !== false,
      maxSizeMB: pdfConfig.maxSizeMB || 20
    }
  },
  memory: {
    externalPdf: {
      enabled: externalPdfConfig.enabled !== false,
      firstTurnFulltext: {
        enabled: firstTurnFulltextConfig.enabled !== false,
        preferFulltextOverRetrieval: firstTurnFulltextConfig.preferFulltextOverRetrieval !== false,
        maxPromptTokens: firstTurnFulltextConfig.maxPromptTokens || 20000,
        maxDocsPerTurn: firstTurnFulltextConfig.maxDocsPerTurn || 2,
        reserveResponseTokens: firstTurnFulltextConfig.reserveResponseTokens || 1200,
        injectPageMarkers: firstTurnFulltextConfig.injectPageMarkers !== false,
        failOnTokenLimit: firstTurnFulltextConfig.failOnTokenLimit !== false
      },
      retrieval: {
        keyword: {
          enabled: retrievalConfig?.keyword?.enabled !== false,
          topK: retrievalConfig?.keyword?.topK || 30,
          minScore: retrievalConfig?.keyword?.minScore || 0.05,
          minKeywordOverlap: retrievalConfig?.keyword?.minKeywordOverlap || 1
        },
        embedding: {
          enabled: embeddingConfig.enabled !== false,
          provider: embeddingConfig.provider || "ollama",
          model: embeddingConfig.model || "bge-m3",
          baseUrl: embeddingConfig.baseUrl || "http://127.0.0.1:11434",
          topK: embeddingConfig.topK || 40,
          minScore: embeddingConfig.minScore || 0.2,
          cacheEmbeddings: embeddingConfig.cacheEmbeddings !== false,
          cachePath: embeddingConfig.cachePath || "server/data/embedding_cache.sqlite"
        },
        queryExpansion: {
          enabled: retrievalConfig?.queryExpansion?.enabled === true,
          targetLanguages: Array.isArray(retrievalConfig?.queryExpansion?.targetLanguages)
            ? retrievalConfig.queryExpansion.targetLanguages
            : ["en"],
          maxVariants: retrievalConfig?.queryExpansion?.maxVariants || 1
        },
        rerank: {
          finalTopK: retrievalConfig?.rerank?.finalTopK || 12,
          weights: {
            keyword: retrievalConfig?.rerank?.weights?.keyword ?? 0.3,
            vector: retrievalConfig?.rerank?.weights?.vector ?? 0.5,
            recency: retrievalConfig?.rerank?.weights?.recency ?? 0.1,
            attachmentPriority: retrievalConfig?.rerank?.weights?.attachmentPriority ?? 0.07,
            pageDiversity: retrievalConfig?.rerank?.weights?.pageDiversity ?? 0.03
          },
          mmr: {
            enabled: retrievalConfig?.rerank?.mmr?.enabled !== false,
            lambda: retrievalConfig?.rerank?.mmr?.lambda ?? 0.75
          }
        },
        budget: {
          maxPromptTokens: budgetConfig.maxPromptTokens || 1600,
          maxChunksPerTurn: budgetConfig.maxChunksPerTurn || 8,
          reserveResponseTokens: budgetConfig.reserveResponseTokens || 1200,
          budgetHardCapTokens: budgetConfig.budgetHardCapTokens || 4000
        },
        docFirst: {
          enabled: docFirstConfig.enabled !== false,
          docTopK: docFirstConfig.docTopK || 2,
          chunksPerDoc: docFirstConfig.chunksPerDoc || 4,
          injectManifest: docFirstConfig.injectManifest !== false,
          injectDocSummary: docFirstConfig.injectDocSummary !== false,
          maxManifestDocs: docFirstConfig.maxManifestDocs || 8,
          summaryCharBudget: docFirstConfig.summaryCharBudget || 8000,
          summaryFallbackEnabled: docFirstConfig.summaryFallbackEnabled !== false,
          docSummaryMaxTokensInPrompt: docFirstConfig.docSummaryMaxTokensInPrompt || 600
        }
      }
    }
  },
  webSearch: {
    enabled: parsedConfig?.webSearch?.enabled !== false,
    maxResults: parsedConfig?.webSearch?.maxResults || 5,
    maxRounds: parsedConfig?.webSearch?.maxRounds || 3,
    searchDepth: parsedConfig?.webSearch?.searchDepth || "advanced",
    includeAnswer: parsedConfig?.webSearch?.includeAnswer !== false,
    includeRawContent: parsedConfig?.webSearch?.includeRawContent === true,
    includeDomains: Array.isArray(parsedConfig?.webSearch?.includeDomains)
      ? parsedConfig.webSearch.includeDomains
      : [],
    excludeDomains: Array.isArray(parsedConfig?.webSearch?.excludeDomains)
      ? parsedConfig.webSearch.excludeDomains
      : []
  }
};
