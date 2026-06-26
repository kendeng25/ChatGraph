const baseUrl = import.meta.env.VITE_API_BASE_URL || "";
import { fetchWithTimeout, readJsonResponse } from "./httpClient.js";

const REQUEST_TIMEOUT_MS = 10000;

export async function fetchSegments() {
  const response = await fetchWithTimeout(`${baseUrl}/api/segments`, {}, REQUEST_TIMEOUT_MS);
  return readJsonResponse(response);
}

export async function fetchSegmentMessages(segmentId) {
  const response = await fetchWithTimeout(
    `${baseUrl}/api/segments/${segmentId}/messages`,
    {},
    REQUEST_TIMEOUT_MS
  );
  return readJsonResponse(response);
}

export async function forkSegment(parentSegmentId, label, forkFromMessageId) {
  const response = await fetchWithTimeout(
    `${baseUrl}/api/segments/${parentSegmentId}/fork`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ label, forkFromMessageId })
    },
    REQUEST_TIMEOUT_MS
  );
  return readJsonResponse(response);
}

export async function switchSegment(segmentId) {
  const response = await fetchWithTimeout(
    `${baseUrl}/api/segments/switch`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ segmentId })
    },
    REQUEST_TIMEOUT_MS
  );
  return readJsonResponse(response);
}

export async function renameSegment(segmentId, label) {
  const response = await fetchWithTimeout(
    `${baseUrl}/api/segments/${segmentId}`,
    {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ label })
    },
    REQUEST_TIMEOUT_MS
  );
  return readJsonResponse(response);
}

export async function deleteSegment(segmentId) {
  const response = await fetchWithTimeout(
    `${baseUrl}/api/segments/${segmentId}`,
    {
      method: "DELETE"
    },
    REQUEST_TIMEOUT_MS
  );
  return readJsonResponse(response);
}

export async function mergeSegments(parentSegmentIds, label, parentAnchors) {
  const response = await fetchWithTimeout(
    `${baseUrl}/api/segments/merge`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        parentSegmentIds,
        label,
        parentAnchors
      })
    },
    REQUEST_TIMEOUT_MS
  );
  return readJsonResponse(response);
}
