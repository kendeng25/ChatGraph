const baseUrl = import.meta.env.VITE_API_BASE_URL || "";
import { fetchWithTimeout, readJsonResponse } from "./httpClient.js";

const REQUEST_TIMEOUT_MS = 200000;

export async function uploadImageAttachment(file) {
  const formData = new FormData();
  formData.append("file", file);

  const response = await fetchWithTimeout(
    `${baseUrl}/api/attachments`,
    {
      method: "POST",
      body: formData
    },
    REQUEST_TIMEOUT_MS
  );

  const payload = await readJsonResponse(response, "Attachment request failed");
  return payload.attachment;
}

export async function uploadAttachment(file) {
  return uploadImageAttachment(file);
}
