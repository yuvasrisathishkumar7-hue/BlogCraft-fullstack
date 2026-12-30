import crypto from "node:crypto";
import { AppError } from "../utils/errors.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function extractOrigin(urlValue) {
  try {
    return new URL(urlValue).origin;
  } catch {
    return null;
  }
}

export function getAuthCookieOptions(env) {
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: env.cookieSecure,
    path: "/",
    maxAge: env.jwtMaxAgeMs,
  };
}

export function getCsrfCookieOptions(env) {
  return {
    httpOnly: false,
    sameSite: "lax",
    secure: env.cookieSecure,
    path: "/",
    maxAge: env.jwtMaxAgeMs,
  };
}

export function clearCookieOptions(env, httpOnly) {
  return {
    httpOnly,
    sameSite: "lax",
    secure: env.cookieSecure,
    path: "/",
  };
}

export function issueCsrfCookie(res, env) {
  const csrfToken = crypto.randomBytes(32).toString("hex");
  res.cookie(env.csrfCookieName, csrfToken, getCsrfCookieOptions(env));
  return csrfToken;
}

export function createVerifyOrigin(env) {
  const allowSet = new Set(env.allowedOrigins);

  return (req, _res, next) => {
    const secFetchSite = req.get("sec-fetch-site")?.toLowerCase();
    if (secFetchSite === "cross-site") {
      return next(
        new AppError(403, "CSRF_ORIGIN_MISMATCH", "Cross-site request is not allowed.")
      );
    }

    const originHeader = req.get("origin");
    const refererHeader = req.get("referer");
    const requestOrigin = originHeader
      ? extractOrigin(originHeader)
      : refererHeader
        ? extractOrigin(refererHeader)
        : null;

    if (requestOrigin) {
      if (!allowSet.has(requestOrigin)) {
        return next(
          new AppError(403, "CSRF_ORIGIN_MISMATCH", "Request origin is not allowed.")
        );
      }
      return next();
    }

    // Fail closed when Origin/Referer are missing on cookie-authenticated mutations
    // or when Fetch Metadata indicates anything other than a same-origin request.
    const isMutating = !SAFE_METHODS.has(req.method);
    const hasAuthCookie = Boolean(req.cookies?.[env.authCookieName]);
    if (isMutating && (hasAuthCookie || (secFetchSite && secFetchSite !== "same-origin"))) {
      return next(
        new AppError(
          403,
          "CSRF_ORIGIN_MISMATCH",
          "Origin or Referer header is required for this request."
        )
      );
    }

    return next();
  };
}

export function createRequireCsrf(env) {
  return (req, _res, next) => {
    const cookieToken = req.cookies?.[env.csrfCookieName];
    const headerToken = req.get("x-csrf-token");

    if (
      typeof cookieToken !== "string" ||
      typeof headerToken !== "string" ||
      cookieToken.length === 0 ||
      headerToken.length === 0
    ) {
      return next(new AppError(403, "CSRF_INVALID", "Missing CSRF token."));
    }

    const cookieBuf = Buffer.from(cookieToken, "utf8");
    const headerBuf = Buffer.from(headerToken, "utf8");

    if (
      cookieBuf.length !== headerBuf.length ||
      !crypto.timingSafeEqual(cookieBuf, headerBuf)
    ) {
      return next(new AppError(403, "CSRF_INVALID", "Invalid CSRF token."));
    }

    return next();
  };
}

// Global defense-in-depth middleware: enforces Origin + CSRF double-submit token
// on every state-changing request that carries the auth cookie, including future routes.
export function createProtectAuthenticatedMutations(env) {
  const verifyOrigin = createVerifyOrigin(env);
  const requireCsrf = createRequireCsrf(env);

  return (req, res, next) => {
    if (SAFE_METHODS.has(req.method)) {
      return next();
    }

    if (!req.cookies?.[env.authCookieName]) {
      return next();
    }

    return verifyOrigin(req, res, (originErr) => {
      if (originErr) return next(originErr);
      return requireCsrf(req, res, next);
    });
  };
}
