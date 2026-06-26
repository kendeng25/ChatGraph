const baseUrl = import.meta.env.VITE_API_BASE_URL || "";
import { fetchWithTimeout, readJsonResponse } from "./httpClient.js";

const REQUEST_TIMEOUT_MS = 10000;

export async function fetchTreeGraph() {
  const response = await fetchWithTimeout(`${baseUrl}/api/tree`, {}, REQUEST_TIMEOUT_MS);
  return readJsonResponse(response, "Failed to load tree graph");
}
