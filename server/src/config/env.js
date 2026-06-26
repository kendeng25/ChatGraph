import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "../../../");

dotenv.config({ path: path.join(rootDir, ".env") });

const providerApiKeys = ["OPENROUTER_API_KEY", "LINGYA_API_KEY"];

const hasAtLeastOneProviderKey = providerApiKeys.some(
  (key) => process.env[key] && String(process.env[key]).trim() !== ""
);

if (!hasAtLeastOneProviderKey) {
  throw new Error(
    "Missing provider API key. Set at least one: OPENROUTER_API_KEY or LINGYA_API_KEY"
  );
}

export const env = {
  openRouterApiKey: process.env.OPENROUTER_API_KEY,
  lingyaApiKey: process.env.LINGYA_API_KEY,
  tavilyApiKey: process.env.TAVILY_API_KEY,
  port: Number(process.env.PORT || 3001),
  viteApiBaseUrl: process.env.VITE_API_BASE_URL || "http://localhost:3001"
};
