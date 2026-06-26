import { EnvHttpProxyAgent, fetch } from "undici";
import { env } from "../config/env.js";

const dispatcher = new EnvHttpProxyAgent();

const TAVILY_API_URL = "https://api.tavily.com/search";

/**
 * Search the web using Tavily API.
 *
 * @param {object} params
 * @param {string} params.query - Search query
 * @param {number} [params.maxResults=5] - Number of results to return
 * @param {string} [params.searchDepth="advanced"] - "basic" or "advanced"
 * @param {boolean} [params.includeAnswer=true] - Whether to include Tavily's AI answer
 * @param {boolean} [params.includeRawContent=false] - Whether to include raw page content
 * @param {string[]} [params.includeDomains=[]] - Domain whitelist
 * @param {string[]} [params.excludeDomains=[]] - Domain blacklist
 * @param {AbortSignal} [params.signal] - Abort signal for cancellation
 * @returns {Promise<Array<{title: string, url: string, content: string, score: number}>>}
 */
export async function searchWeb({
  query,
  maxResults = 5,
  searchDepth = "advanced",
  includeAnswer = true,
  includeRawContent = false,
  includeDomains = [],
  excludeDomains = [],
  signal
}) {
  const apiKey = env.tavilyApiKey;

  if (!apiKey || String(apiKey).trim() === "") {
    const error = new Error(
      "Tavily API key is not configured. Set TAVILY_API_KEY in .env to enable web search."
    );
    error.statusCode = 500;
    error.code = "WEB_SEARCH_API_KEY_MISSING";
    throw error;
  }

  const body = {
    query,
    max_results: maxResults,
    search_depth: searchDepth,
    include_answer: includeAnswer,
    include_raw_content: includeRawContent
  };

  if (includeDomains.length > 0) {
    body.include_domains = includeDomains;
  }

  if (excludeDomains.length > 0) {
    body.exclude_domains = excludeDomains;
  }

  const response = await fetch(TAVILY_API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify(body),
    signal,
    dispatcher
  });

  if (!response.ok) {
    const errorMessage = await response
      .text()
      .catch(() => "Tavily search request failed");
    const error = new Error(`Tavily search failed (${response.status}): ${errorMessage}`);
    error.statusCode = 502;
    error.code = "WEB_SEARCH_FAILED";
    throw error;
  }

  const data = await response.json().catch(() => ({}));

  const results = [];

  // Include Tavily's AI-generated answer as the first result if available
  if (includeAnswer && typeof data.answer === "string" && data.answer.trim().length > 0) {
    results.push({
      title: "AI Summary",
      url: "",
      content: data.answer,
      score: 1.0
    });
  }

  // Append search results
  const searchResults = Array.isArray(data.results) ? data.results : [];
  for (const item of searchResults) {
    results.push({
      title: item.title || "Untitled",
      url: item.url || "",
      content: item.content || "",
      score: typeof item.score === "number" ? item.score : 0
    });
  }

  return results;
}