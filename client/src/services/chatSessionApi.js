const baseUrl = import.meta.env.VITE_API_BASE_URL || "";
import { fetchWithTimeout, readJsonResponse } from "./httpClient.js";

const REQUEST_TIMEOUT_MS = 10000;

export async function fetchChats() {
  const response = await fetchWithTimeout(`${baseUrl}/api/chats`, {}, REQUEST_TIMEOUT_MS);
  return readJsonResponse(response, "Chat session request failed");
}

export async function createChat(name) {
  const response = await fetchWithTimeout(
    `${baseUrl}/api/chats`,
    {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ name })
    },
    REQUEST_TIMEOUT_MS
  );
  return readJsonResponse(response, "Chat session request failed");
}

export async function switchChat(chatId) {
  const response = await fetchWithTimeout(
    `${baseUrl}/api/chats/switch`,
    {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ chatId })
    },
    REQUEST_TIMEOUT_MS
  );
  return readJsonResponse(response, "Chat session request failed");
}

export async function deleteChat(chatId) {
  const response = await fetchWithTimeout(
    `${baseUrl}/api/chats/${chatId}`,
    { method: "DELETE" },
    REQUEST_TIMEOUT_MS
  );
  return readJsonResponse(response, "Delete chat request failed");
}
