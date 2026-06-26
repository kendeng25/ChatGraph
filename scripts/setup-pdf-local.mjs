import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

const rootDir = process.cwd();
const npmCommand = "npm";

function runCommand(args, cwd, allowFailure = false) {
  return new Promise((resolve, reject) => {
    const child = spawn(npmCommand, args, {
      cwd,
      stdio: "inherit",
      windowsHide: true,
      shell: true
    });

    child.on("exit", (code) => {
      if (code === 0 || allowFailure) {
        resolve();
        return;
      }
      reject(new Error(`Command failed: npm ${args.join(" ")}`));
    });

    child.on("error", reject);
  });
}

function ensureObject(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function applyConfigDefaults(config) {
  const next = { ...config };
  next.attachments = ensureObject(next.attachments);
  next.attachments.pdf = ensureObject(next.attachments.pdf);
  if (next.attachments.pdf.enabled === undefined) {
    next.attachments.pdf.enabled = true;
  }
  if (!Number.isInteger(next.attachments.pdf.maxSizeMB) || next.attachments.pdf.maxSizeMB <= 0) {
    next.attachments.pdf.maxSizeMB = 20;
  }

  next.memory = ensureObject(next.memory);
  next.memory.externalPdf = ensureObject(next.memory.externalPdf);
  if (next.memory.externalPdf.enabled === undefined) {
    next.memory.externalPdf.enabled = true;
  }

  next.memory.externalPdf.firstTurnFulltext = ensureObject(next.memory.externalPdf.firstTurnFulltext);
  const firstTurnFulltext = next.memory.externalPdf.firstTurnFulltext;
  if (firstTurnFulltext.enabled === undefined) firstTurnFulltext.enabled = true;
  if (firstTurnFulltext.preferFulltextOverRetrieval === undefined) firstTurnFulltext.preferFulltextOverRetrieval = true;
  if (!Number.isInteger(firstTurnFulltext.maxPromptTokens) || firstTurnFulltext.maxPromptTokens <= 0) {
    firstTurnFulltext.maxPromptTokens = 20000;
  }
  if (!Number.isInteger(firstTurnFulltext.maxDocsPerTurn) || firstTurnFulltext.maxDocsPerTurn <= 0) {
    firstTurnFulltext.maxDocsPerTurn = 2;
  }
  if (!Number.isInteger(firstTurnFulltext.reserveResponseTokens) || firstTurnFulltext.reserveResponseTokens <= 0) {
    firstTurnFulltext.reserveResponseTokens = 1200;
  }
  if (firstTurnFulltext.injectPageMarkers === undefined) firstTurnFulltext.injectPageMarkers = true;
  if (firstTurnFulltext.failOnTokenLimit === undefined) firstTurnFulltext.failOnTokenLimit = true;

  next.memory.externalPdf.retrieval = ensureObject(next.memory.externalPdf.retrieval);
  const retrieval = next.memory.externalPdf.retrieval;

  retrieval.keyword = ensureObject(retrieval.keyword);
  if (retrieval.keyword.enabled === undefined) retrieval.keyword.enabled = true;
  if (!Number.isInteger(retrieval.keyword.topK) || retrieval.keyword.topK <= 0) retrieval.keyword.topK = 30;
  if (typeof retrieval.keyword.minScore !== "number") retrieval.keyword.minScore = 0.05;
  if (!Number.isInteger(retrieval.keyword.minKeywordOverlap) || retrieval.keyword.minKeywordOverlap <= 0) {
    retrieval.keyword.minKeywordOverlap = 1;
  }

  retrieval.embedding = ensureObject(retrieval.embedding);
  if (retrieval.embedding.enabled === undefined) retrieval.embedding.enabled = true;
  if (!["ollama"].includes(retrieval.embedding.provider)) retrieval.embedding.provider = "ollama";
  if (typeof retrieval.embedding.model !== "string" || retrieval.embedding.model.trim().length === 0) {
    retrieval.embedding.model = "bge-m3";
  }
  if (typeof retrieval.embedding.baseUrl !== "string" || retrieval.embedding.baseUrl.trim().length === 0) {
    retrieval.embedding.baseUrl = "http://127.0.0.1:11434";
  }
  if (!Number.isInteger(retrieval.embedding.topK) || retrieval.embedding.topK <= 0) retrieval.embedding.topK = 40;
  if (typeof retrieval.embedding.minScore !== "number") retrieval.embedding.minScore = 0.2;
  if (retrieval.embedding.cacheEmbeddings === undefined) retrieval.embedding.cacheEmbeddings = true;
  if (typeof retrieval.embedding.cachePath !== "string" || retrieval.embedding.cachePath.trim().length === 0) {
    retrieval.embedding.cachePath = "server/data/embedding_cache.sqlite";
  }

  retrieval.queryExpansion = ensureObject(retrieval.queryExpansion);
  if (retrieval.queryExpansion.enabled === undefined) retrieval.queryExpansion.enabled = false;
  if (!Array.isArray(retrieval.queryExpansion.targetLanguages) || retrieval.queryExpansion.targetLanguages.length === 0) {
    retrieval.queryExpansion.targetLanguages = ["en"];
  }
  if (!Number.isInteger(retrieval.queryExpansion.maxVariants) || retrieval.queryExpansion.maxVariants <= 0) {
    retrieval.queryExpansion.maxVariants = 1;
  }

  retrieval.rerank = ensureObject(retrieval.rerank);
  if (!Number.isInteger(retrieval.rerank.finalTopK) || retrieval.rerank.finalTopK <= 0) retrieval.rerank.finalTopK = 12;
  retrieval.rerank.weights = ensureObject(retrieval.rerank.weights);
  if (typeof retrieval.rerank.weights.keyword !== "number") retrieval.rerank.weights.keyword = 0.3;
  if (typeof retrieval.rerank.weights.vector !== "number") retrieval.rerank.weights.vector = 0.5;
  if (typeof retrieval.rerank.weights.recency !== "number") retrieval.rerank.weights.recency = 0.1;
  if (typeof retrieval.rerank.weights.attachmentPriority !== "number") retrieval.rerank.weights.attachmentPriority = 0.07;
  if (typeof retrieval.rerank.weights.pageDiversity !== "number") retrieval.rerank.weights.pageDiversity = 0.03;
  retrieval.rerank.mmr = ensureObject(retrieval.rerank.mmr);
  if (retrieval.rerank.mmr.enabled === undefined) retrieval.rerank.mmr.enabled = true;
  if (typeof retrieval.rerank.mmr.lambda !== "number") retrieval.rerank.mmr.lambda = 0.75;

  retrieval.budget = ensureObject(retrieval.budget);
  if (!Number.isInteger(retrieval.budget.maxPromptTokens) || retrieval.budget.maxPromptTokens <= 0) {
    retrieval.budget.maxPromptTokens = 1600;
  }
  if (!Number.isInteger(retrieval.budget.maxChunksPerTurn) || retrieval.budget.maxChunksPerTurn <= 0) {
    retrieval.budget.maxChunksPerTurn = 8;
  }
  if (!Number.isInteger(retrieval.budget.reserveResponseTokens) || retrieval.budget.reserveResponseTokens <= 0) {
    retrieval.budget.reserveResponseTokens = 1200;
  }
  if (!Number.isInteger(retrieval.budget.budgetHardCapTokens) || retrieval.budget.budgetHardCapTokens <= 0) {
    retrieval.budget.budgetHardCapTokens = 4000;
  }

  retrieval.docFirst = ensureObject(retrieval.docFirst);
  if (retrieval.docFirst.enabled === undefined) retrieval.docFirst.enabled = true;
  if (!Number.isInteger(retrieval.docFirst.docTopK) || retrieval.docFirst.docTopK <= 0) retrieval.docFirst.docTopK = 2;
  if (!Number.isInteger(retrieval.docFirst.chunksPerDoc) || retrieval.docFirst.chunksPerDoc <= 0) {
    retrieval.docFirst.chunksPerDoc = 4;
  }
  if (retrieval.docFirst.injectManifest === undefined) retrieval.docFirst.injectManifest = true;
  if (retrieval.docFirst.injectDocSummary === undefined) retrieval.docFirst.injectDocSummary = true;
  if (!Number.isInteger(retrieval.docFirst.maxManifestDocs) || retrieval.docFirst.maxManifestDocs <= 0) {
    retrieval.docFirst.maxManifestDocs = 8;
  }
  if (!Number.isInteger(retrieval.docFirst.summaryCharBudget) || retrieval.docFirst.summaryCharBudget <= 0) {
    retrieval.docFirst.summaryCharBudget = 8000;
  }
  if (retrieval.docFirst.summaryFallbackEnabled === undefined) retrieval.docFirst.summaryFallbackEnabled = true;
  if (
    !Number.isInteger(retrieval.docFirst.docSummaryMaxTokensInPrompt) ||
    retrieval.docFirst.docSummaryMaxTokensInPrompt <= 0
  ) {
    retrieval.docFirst.docSummaryMaxTokensInPrompt = 600;
  }

  return next;
}

function updateConfigFile() {
  const configPath = path.join(rootDir, "config.json");
  if (!fs.existsSync(configPath)) {
    throw new Error("Missing config.json in repository root");
  }

  const raw = fs.readFileSync(configPath, "utf-8");
  const current = JSON.parse(raw);
  const next = applyConfigDefaults(current);
  const nextRaw = `${JSON.stringify(next, null, 2)}\n`;

  if (nextRaw !== raw) {
    fs.writeFileSync(configPath, nextRaw, "utf-8");
    console.log("Updated config.json with PDF retrieval defaults.");
  } else {
    console.log("config.json already contains required PDF retrieval defaults.");
  }
}

async function main() {
  const serverDir = path.join(rootDir, "server");
  const clientDir = path.join(rootDir, "client");

  console.log("[1/4] Installing server dependencies...");
  await runCommand(["install"], serverDir);

  console.log("[2/4] Installing client dependencies...");
  await runCommand(["install"], clientDir);

  console.log("[3/4] Applying config defaults...");
  updateConfigFile();

  console.log("[4/4] Running migrations...");
  await runCommand(["run", "migrate"], serverDir);

  console.log("Warmup: ensuring Ollama embedding model is available...");
  await runCommand(["run", "warmup:ollama"], serverDir, true);

  console.log("Warmup: validating embedding endpoint...");
  await runCommand(["run", "warmup:embedding"], serverDir, true);

  console.log("Setup completed. You can now run: npm run dev");
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
