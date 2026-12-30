import { AppError } from "../utils/errors.js";
import { verifyAccessToken } from "../utils/jwt.js";

export function createAuthMiddleware(db, env) {
  const findUserById = db.prepare(
    "SELECT id, name, email, role, created_at FROM users WHERE id = ?"
  );

  function loadUserFromCookie(req) {
    const token = req.cookies?.[env.authCookieName];
    if (!token) return null;

    let payload;
    try {
      payload = verifyAccessToken(token, env);
    } catch {
      return null;
    }

    return findUserById.get(payload.sub) || null;
  }

  function requireAuth(req, _res, next) {
    const token = req.cookies?.[env.authCookieName];
    if (!token) {
      return next(new AppError(401, "UNAUTHORIZED", "Authentication required."));
    }

    let payload;
    try {
      payload = verifyAccessToken(token, env);
    } catch {
      return next(
        new AppError(401, "UNAUTHORIZED", "Invalid or expired session.")
      );
    }

    const user = findUserById.get(payload.sub);
    if (!user) {
      return next(new AppError(401, "UNAUTHORIZED", "Authentication required."));
    }

    req.user = user;
    return next();
  }

  function optionalAuth(req, _res, next) {
    req.user = loadUserFromCookie(req);
    return next();
  }

  function requireAdmin(req, _res, next) {
    if (!req.user) {
      return next(new AppError(401, "UNAUTHORIZED", "Authentication required."));
    }
    if (req.user.role !== "admin") {
      return next(
        new AppError(403, "FORBIDDEN", "Admin permission is required.")
      );
    }
    return next();
  }

  return { requireAuth, optionalAuth, requireAdmin };
}
