import { Router } from "express";
import { createTagsController } from "../controllers/tags.controller.js";
import { createAuthMiddleware } from "../middleware/auth.js";

export function createTagsRouter(db, env) {
  const router = Router();
  const controller = createTagsController(db);
  const { requireAuth, optionalAuth, requireAdmin } = createAuthMiddleware(db, env);

  router.get("/", optionalAuth, controller.listTags);
  // Global protectAuthenticatedMutations enforces Origin + CSRF on POST/PUT/DELETE.
  router.post("/", requireAuth, controller.createTag);
  router.put("/:id", requireAuth, requireAdmin, controller.updateTag);
  router.delete("/:id", requireAuth, requireAdmin, controller.deleteTag);

  return router;
}
