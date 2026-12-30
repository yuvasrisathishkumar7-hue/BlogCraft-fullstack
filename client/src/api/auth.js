import { apiRequest, setCsrfToken } from "./client";

export async function fetchCurrentUser() {
  const payload = await apiRequest("/api/auth/me");
  return payload.data.user;
}

export async function registerUser({ name, email, password, confirmPassword }) {
  const payload = await apiRequest("/api/auth/register", {
    method: "POST",
    body: { name, email, password, confirmPassword },
  });
  return payload.data.user;
}

export async function loginUser({ email, password }) {
  const payload = await apiRequest("/api/auth/login", {
    method: "POST",
    body: { email, password },
  });
  return payload.data.user;
}

export async function logoutUser() {
  await apiRequest("/api/auth/logout", {
    method: "POST",
    requireCsrf: true,
  });
  setCsrfToken(null);
}
