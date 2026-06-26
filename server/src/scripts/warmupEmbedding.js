import { appConfig } from "../config/appConfig.js";
import { createEmbeddings } from "../services/embeddingService.js";

async function main() {
  const embeddingConfig = appConfig.memory.externalPdf.retrieval.embedding;

  if (!appConfig.memory.externalPdf.enabled || !embeddingConfig.enabled) {
    console.log("[embedding-warmup] skipped: external PDF retrieval embedding is disabled");
    return;
  }

  if (embeddingConfig.provider !== "ollama") {
    console.log("[embedding-warmup] skipped: embedding provider is not ollama");
    return;
  }

  const vectors = await createEmbeddings(["warmup text", "multilingual retrieval warmup"]);
  if (!Array.isArray(vectors) || vectors.length === 0) {
    throw new Error("Embedding warmup did not return vectors");
  }

  console.log("[embedding-warmup] ollama embedding endpoint is ready");
}

main().catch((error) => {
  console.error(`[embedding-warmup] failed: ${error.message}`);
  process.exit(1);
});
