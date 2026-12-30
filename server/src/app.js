import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { createProtectAuthenticatedMutations } from "./middleware/csrf.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";
import { createAuthRouter } from "./routes/auth.routes.js";
import { createPostsRouter } from "./routes/posts.routes.js";
import { createTagsRouter } from "./routes/tags.routes.js";

export function createApp({ db, env, rateLimitOptions = {} }) {
  const app = express();

  if (env.trustProxy !== false) {
    app.set("trust proxy", env.trustProxy);
  }

  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || env.allowedOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());
  app.use(createProtectAuthenticatedMutations(env));

  // Health Check API
  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      message: "BlogCraft API Connected Successfully",
    });
  });

  app.use("/api/auth", createAuthRouter(db, env, rateLimitOptions));
  app.use("/api/posts", createPostsRouter(db, env));
  app.use("/api/tags", createTagsRouter(db, env));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
