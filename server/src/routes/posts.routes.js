import { Router } from "express";
import { createPostsController } from "../controllers/posts.controller.js";
import { createAuthMiddleware } from "../middleware/auth.js";

export function createPostsRouter(db, env) {
  const router = Router();
  const controller = createPostsController(db);
  const { requireAuth, optionalAuth } = createAuthMiddleware(db, env);

  router.get("/", controller.listPublishedPosts);
  // Register /mine before /:id so "mine" is never matched as a post ID.
  router.get("/mine", requireAuth, controller.listMyPosts);
  router.get("/:id", optionalAuth, controller.getPostById);
  // Global protectAuthenticatedMutations middleware enforces Origin + CSRF on POST/PUT/PATCH/DELETE.
  router.post("/", requireAuth, controller.createPost);
  router.put("/:id", requireAuth, controller.updatePost);
  router.patch("/:id/publish", requireAuth, controller.publishPost);
  router.delete("/:id", requireAuth, controller.deletePost);

  return router;
}
