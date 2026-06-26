import { appConfig } from "../config/appConfig.js";

async function main() {
  const embeddingConfig = appConfig.memory.externalPdf.retrieval.embedding;

  if (!appConfig.memory.externalPdf.enabled || !embeddingConfig.enabled) {
    console.log("[ollama-warmup] skipped: external PDF retrieval embedding is disabled");
    return;
  }

  if (embeddingConfig.provider !== "ollama") {
    console.log("[ollama-warmup] skipped: embedding provider is not ollama");
    return;
  }

  const baseUrl = String(embeddingConfig.baseUrl || "http://127.0.0.1:11434").replace(/\/$/, "");
  const model = embeddingConfig.model;
  const response = await fetch(`${baseUrl}/api/pull`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      name: model,
      stream: false
    })
  });

  if (!response.ok) {
    const details = await response.text().catch(() => "");
    throw new Error(`Ollama pull failed (${response.status}): ${details || response.statusText}`);
  }

  console.log(`[ollama-warmup] model '${model}' is ready`);
}

main().catch((error) => {
  console.error(`[ollama-warmup] failed: ${error.message}`);
  process.exit(1);
});
