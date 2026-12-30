import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { createAuthController } from "../controllers/auth.controller.js";
import { createAuthMiddleware } from "../middleware/auth.js";
import { createRequireCsrf, createVerifyOrigin } from "../middleware/csrf.js";

function createRateLimiter(options) {
  return rateLimit({
    windowMs: options.windowMs,
    limit: options.limit,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        ok: false,
        error: {
          code: "TOO_MANY_REQUESTS",
          message: options.message,
        },
      });
    },
  });
}

export function createAuthRouter(db, env, rateLimitOptions = {}) {
  const router = Router();
  const controller = createAuthController(db, env);
  const { requireAuth } = createAuthMiddleware(db, env);
  const verifyOrigin = createVerifyOrigin(env);
  const requireCsrf = createRequireCsrf(env);

  const loginLimiter = createRateLimiter({
    windowMs: rateLimitOptions.loginWindowMs ?? 15 * 60 * 1000,
    limit: rateLimitOptions.loginMax ?? 10,
    message: "Too many login attempts. Please try again later.",
  });

  const registerLimiter = createRateLimiter({
    windowMs: rateLimitOptions.registerWindowMs ?? 60 * 60 * 1000,
    limit: rateLimitOptions.registerMax ?? 20,
    message: "Too many registration attempts. Please try again later.",
  });

  router.get("/csrf", verifyOrigin, controller.getCsrf);
  router.post("/register", verifyOrigin, registerLimiter, controller.register);
  router.post("/login", verifyOrigin, loginLimiter, controller.login);
  router.post("/logout", verifyOrigin, requireCsrf, controller.logout);
  router.get("/me", requireAuth, controller.me);

  return router;
}
