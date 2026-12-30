const CSRF_COOKIE_NAME = "blogcraft_csrf";
let inMemoryCsrfToken = null;

function readCookie(name) {
  if (typeof document === "undefined") return null;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = document.cookie.match(new RegExp(`(?:^|; )${escaped}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

export function setCsrfToken(token) {
  inMemoryCsrfToken = token || null;
}

export function getCsrfToken() {
  // Always prefer the live browser cookie so cross-tab logout or token rotation
  // never leaves this tab sending a stale in-memory token.
  if (typeof document !== "undefined") {
    const cookieToken = readCookie(CSRF_COOKIE_NAME);
    inMemoryCsrfToken = cookieToken;
    return cookieToken;
  }
  return inMemoryCsrfToken;
}

export class ApiError extends Error {
  constructor(status, code, message, details = undefined) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function ensureCsrfToken() {
  const existing = getCsrfToken();
  if (existing) return existing;

  const response = await fetch("/api/auth/csrf", {
    method: "GET",
    credentials: "include",
  });
  const payload = await response.json().catch(() => null);
  if (response.ok && payload?.ok && payload.data?.csrfToken) {
    setCsrfToken(payload.data.csrfToken);
    return payload.data.csrfToken;
  }
  return null;
}

export async function apiRequest(path, options = {}) {
  const {
    method = "GET",
    body = undefined,
    requireCsrf = false,
    headers: customHeaders = {},
  } = options;

  const headers = { ...customHeaders };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  if (requireCsrf) {
    const csrfToken = await ensureCsrfToken();
    if (csrfToken) {
      headers["X-CSRF-Token"] = csrfToken;
    }
  }

  let response;
  try {
    response = await fetch(path, {
      method,
      credentials: "include",
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(
      0,
      "NETWORK_ERROR",
      "Unable to reach the server. Please check that the backend is running."
    );
  }

  const payload = await response.json().catch(() => null);

  if (!response.ok || payload?.ok === false) {
    throw new ApiError(
      response.status,
      payload?.error?.code || "REQUEST_FAILED",
      payload?.error?.message || "Something went wrong. Please try again.",
      payload?.error?.details
    );
  }

  if (payload?.data?.csrfToken) {
    setCsrfToken(payload.data.csrfToken);
  }

  return payload;
}
