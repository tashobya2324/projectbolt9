// A small fetch helper shared by every web app (docs/SRS.md Section 11:
// "shared fetch and map helpers in shared/"). Always sends the session
// cookie, since that is how every logged-in endpoint in Section 9.1
// authenticates a browser request.

export const API_BASE = window.BOLT_API_BASE || "";

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.detail || body?.error || `request failed with status ${status}`);
    this.status = status;
    this.body = body;
  }
}

export async function apiFetch(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    credentials: "include",
    headers: {
      "content-type": "application/json",
      ...options.headers,
    },
  });

  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (!response.ok) {
    throw new ApiError(response.status, body);
  }
  return body;
}

export function apiPost(path, data) {
  return apiFetch(path, { method: "POST", body: JSON.stringify(data) });
}

export function apiGet(path) {
  return apiFetch(path, { method: "GET" });
}
