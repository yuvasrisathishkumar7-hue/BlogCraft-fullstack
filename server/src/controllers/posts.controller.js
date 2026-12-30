import crypto from "node:crypto";
import { z } from "zod";
import { AppError } from "../utils/errors.js";
import { normalizeTagKey } from "../utils/tags.js";

const PUBLISH_TITLE_MIN = 3;
const PUBLISH_TITLE_MAX = 150;
const PUBLISH_CONTENT_MIN = 50;
const MAX_TAGS_PER_POST = 10;
const MAX_RAW_TAG_IDS_INPUT = 50;
const ALLOWED_PUBLIC_POST_QUERY_PARAMS = new Set(["q", "tag"]);

function isSafeImageUrl(value) {
  if (value === null || value === "") return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function escapeLikePattern(value) {
  return value.replace(/[\\%_]/g, "\\$&");
}

function parsePublicPostQuery(rawQuery) {
  const query = rawQuery && typeof rawQuery === "object" ? rawQuery : {};

  for (const key of Object.keys(query)) {
    if (!ALLOWED_PUBLIC_POST_QUERY_PARAMS.has(key)) {
      throw new AppError(
        400,
        "INVALID_QUERY_PARAMETER",
        `Unsupported query parameter: ${key}.`
      );
    }
    if (typeof query[key] !== "string") {
      throw new AppError(
        400,
        "INVALID_QUERY_PARAMETER",
        `Query parameter "${key}" must be a single string value.`
      );
    }
  }

  const q = typeof query.q === "string" ? query.q.trim() : "";
  const tag = typeof query.tag === "string" ? query.tag.trim() : "";

  if (q.length > 200) {
    throw new AppError(
      400,
      "INVALID_QUERY_PARAMETER",
      'Query parameter "q" must be at most 200 characters.'
    );
  }
  if (tag.length > 80) {
    throw new AppError(
      400,
      "INVALID_QUERY_PARAMETER",
      'Query parameter "tag" must be at most 80 characters.'
    );
  }

  return { q, tag };
}

const tagIdsSchema = z
  .array(z.string().trim().min(1, "Tag ID cannot be empty."))
  .max(MAX_RAW_TAG_IDS_INPUT, `Too many tag IDs provided (max ${MAX_RAW_TAG_IDS_INPUT}).`)
  .transform((ids) => [...new Set(ids)])
  .refine(
    (uniqueIds) => uniqueIds.length <= MAX_TAGS_PER_POST,
    `A post can have at most ${MAX_TAGS_PER_POST} tags.`
  );

// Strict schemas intentionally exclude status, published_at, user_id, id, and timestamps
// so POST and PUT cannot bypass PATCH /api/posts/:id/publish or tamper with ownership.
const createDraftSchema = z
  .object({
    title: z
      .string({ required_error: "Title is required." })
      .trim()
      .min(1, "Title is required.")
      .max(PUBLISH_TITLE_MAX, `Title must be at most ${PUBLISH_TITLE_MAX} characters.`),
    content: z.string().default(""),
    excerpt: z.string().trim().max(300, "Excerpt must be at most 300 characters.").nullable().optional(),
    featured_image: z
      .string()
      .trim()
      .refine(isSafeImageUrl, "Featured image must be a valid http or https URL.")
      .nullable()
      .optional(),
    tagIds: tagIdsSchema.optional(),
  })
  .strict();

const updateDraftSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "Title cannot be empty.")
      .max(PUBLISH_TITLE_MAX, `Title must be at most ${PUBLISH_TITLE_MAX} characters.`)
      .optional(),
    content: z.string().optional(),
    excerpt: z.string().trim().max(300, "Excerpt must be at most 300 characters.").nullable().optional(),
    featured_image: z
      .string()
      .trim()
      .refine(isSafeImageUrl, "Featured image must be a valid http or https URL.")
      .nullable()
      .optional(),
    tagIds: tagIdsSchema.optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: "Provide at least one field to update.",
  });

function validateReadyToPublish(post) {
  const details = [];
  const title = typeof post.title === "string" ? post.title.trim() : "";
  const content = typeof post.content === "string" ? post.content.trim() : "";

  if (title.length < PUBLISH_TITLE_MIN || title.length > PUBLISH_TITLE_MAX) {
    details.push({
      field: "title",
      message: `Title must be between ${PUBLISH_TITLE_MIN} and ${PUBLISH_TITLE_MAX} characters to publish.`,
    });
  }

  if (content.length < PUBLISH_CONTENT_MIN) {
    details.push({
      field: "content",
      message: `Content must be at least ${PUBLISH_CONTENT_MIN} characters to publish.`,
    });
  }

  return details;
}

export function createPostsController(db) {
  const findMyPosts = db.prepare(`
    SELECT id, user_id, title, excerpt, status, featured_image, created_at, updated_at, published_at
    FROM posts
    WHERE user_id = ?
    ORDER BY updated_at DESC, created_at DESC
  `);

  const findOwnedPost = db.prepare(`
    SELECT id, user_id, title, excerpt, content, featured_image, status, created_at, updated_at, published_at
    FROM posts
    WHERE id = ? AND user_id = ?
  `);

  const findPostWithAuthorById = db.prepare(`
    SELECT
      p.id,
      p.user_id,
      p.title,
      p.excerpt,
      p.content,
      p.featured_image,
      p.status,
      p.created_at,
      p.updated_at,
      p.published_at,
      u.id AS author_id,
      u.name AS author_name
    FROM posts p
    INNER JOIN users u ON u.id = p.user_id
    WHERE p.id = ?
  `);

  const findTagsForPost = db.prepare(`
    SELECT t.id, t.name
    FROM tags t
    INNER JOIN post_tags pt ON pt.tag_id = t.id
    WHERE pt.post_id = ?
    ORDER BY t.name COLLATE NOCASE ASC
  `);

  const insertDraftPost = db.prepare(`
    INSERT INTO posts (id, user_id, title, excerpt, content, featured_image, status, created_at, updated_at, published_at)
    VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, ?, NULL)
  `);

  const updateOwnedPostContent = db.prepare(`
    UPDATE posts
    SET title = ?, excerpt = ?, content = ?, featured_image = ?, updated_at = ?
    WHERE id = ? AND user_id = ?
  `);

  const publishOwnedDraft = db.prepare(`
    UPDATE posts
    SET status = 'published', published_at = ?, updated_at = ?
    WHERE id = ? AND user_id = ? AND status = 'draft'
  `);

  const insertPostTag = db.prepare(`
    INSERT INTO post_tags (post_id, tag_id)
    VALUES (?, ?)
  `);

  const deletePostTagsForPost = db.prepare(`
    DELETE FROM post_tags
    WHERE post_id = ?
  `);

  const findTagIdsForOwnedPost = db.prepare(`
    SELECT pt.tag_id
    FROM post_tags pt
    INNER JOIN posts p ON p.id = pt.post_id
    WHERE pt.post_id = ? AND p.user_id = ?
  `);

  const deleteOwnedPost = db.prepare(`
    DELETE FROM posts
    WHERE id = ? AND user_id = ?
  `);

  const deleteUnusedTag = db.prepare(`
    DELETE FROM tags
    WHERE id = ?
      AND NOT EXISTS (
        SELECT 1 FROM post_tags WHERE tag_id = ?
      )
  `);

  function hydratePost(row) {
    return {
      ...row,
      tags: findTagsForPost.all(row.id),
    };
  }

  function toPublicPostResponse(row, includeContent = false) {
    const post = {
      id: row.id,
      title: row.title,
      excerpt: row.excerpt,
      featured_image: row.featured_image,
      status: row.status,
      created_at: row.created_at,
      updated_at: row.updated_at,
      published_at: row.published_at,
      // Strict author allowlist: only id and name are exposed.
      author: {
        id: row.author_id,
        name: row.author_name,
      },
      tags: findTagsForPost.all(row.id),
    };
    if (includeContent) {
      post.content = row.content;
    }
    return post;
  }

  function findInvalidTagIds(tagIds) {
    if (!tagIds || tagIds.length === 0) return [];
    const placeholders = tagIds.map(() => "?").join(", ");
    const existingRows = db
      .prepare(`SELECT id FROM tags WHERE id IN (${placeholders})`)
      .all(...tagIds);
    const existingSet = new Set(existingRows.map((row) => row.id));
    return tagIds.filter((id) => !existingSet.has(id));
  }

  function listPublishedPosts(req, res) {
    const { q, tag } = parsePublicPostQuery(req.query);

    const conditions = ["p.status = 'published'"];
    const params = [];

    if (q) {
      const escapedPattern = `%${escapeLikePattern(q)}%`;
      conditions.push(
        "(p.title LIKE ? ESCAPE '\\' OR COALESCE(p.excerpt, '') LIKE ? ESCAPE '\\' OR p.content LIKE ? ESCAPE '\\')"
      );
      params.push(escapedPattern, escapedPattern, escapedPattern);
    }

    if (tag) {
      const normalizedTag = normalizeTagKey(tag);
      conditions.push(`
        EXISTS (
          SELECT 1
          FROM post_tags pt_filter
          INNER JOIN tags t_filter ON t_filter.id = pt_filter.tag_id
          WHERE pt_filter.post_id = p.id
            AND (t_filter.normalized_name = ? OR t_filter.id = ?)
        )
      `);
      params.push(normalizedTag, tag);
    }

    const sql = `
      SELECT
        p.id,
        p.title,
        p.excerpt,
        p.featured_image,
        p.status,
        p.created_at,
        p.updated_at,
        p.published_at,
        u.id AS author_id,
        u.name AS author_name
      FROM posts p
      INNER JOIN users u ON u.id = p.user_id
      WHERE ${conditions.join(" AND ")}
      ORDER BY p.published_at DESC, p.created_at DESC
    `;

    const rows = db.prepare(sql).all(...params);
    const posts = rows.map((row) => toPublicPostResponse(row, false));

    res.set("Cache-Control", "public, max-age=60");
    res.json({
      ok: true,
      data: { posts },
    });
  }

  function getPostById(req, res) {
    const postId = typeof req.params.id === "string" ? req.params.id.trim() : "";
    if (!postId) {
      throw new AppError(404, "POST_NOT_FOUND", "Post not found.");
    }

    const row = findPostWithAuthorById.get(postId);
    if (!row) {
      throw new AppError(404, "POST_NOT_FOUND", "Post not found.");
    }

    if (row.status === "draft") {
      // Drafts are strictly author-only: visitors, other users, and admins receive identical 404.
      if (!req.user || req.user.id !== row.user_id) {
        throw new AppError(404, "POST_NOT_FOUND", "Post not found.");
      }
      res.set("Cache-Control", "private, no-store");
    } else {
      res.set("Cache-Control", "public, max-age=60");
    }

    res.json({
      ok: true,
      data: { post: toPublicPostResponse(row, true) },
    });
  }

  function listMyPosts(req, res) {
    const rows = findMyPosts.all(req.user.id);
    const posts = rows.map(hydratePost);

    res.set("Cache-Control", "private, no-store");
    res.json({
      ok: true,
      data: { posts },
    });
  }

  function createPost(req, res) {
    const parsed = createDraftSchema.parse(req.body ?? {});
    const tagIds = parsed.tagIds ?? [];
    const now = new Date().toISOString();
    const postId = crypto.randomUUID();

    let inTransaction = false;
    let created;
    try {
      db.exec("BEGIN IMMEDIATE");
      inTransaction = true;

      const invalidTagIds = findInvalidTagIds(tagIds);
      if (invalidTagIds.length > 0) {
        db.exec("ROLLBACK");
        inTransaction = false;
        throw new AppError(
          400,
          "INVALID_TAG_IDS",
          "One or more tag IDs do not exist.",
          { invalidTagIds }
        );
      }

      // Status is strictly server-controlled: new posts always start as drafts.
      insertDraftPost.run(
        postId,
        req.user.id,
        parsed.title,
        parsed.excerpt ?? null,
        parsed.content,
        parsed.featured_image || null,
        now,
        now
      );

      for (const tagId of tagIds) {
        insertPostTag.run(postId, tagId);
      }

      created = findOwnedPost.get(postId, req.user.id);
      db.exec("COMMIT");
      inTransaction = false;
    } catch (err) {
      if (inTransaction) {
        try {
          db.exec("ROLLBACK");
        } catch {
          // Ignore rollback failure if SQLite already closed the transaction.
        }
      }
      throw err;
    }

    res.set("Cache-Control", "private, no-store");
    res.status(201).json({
      ok: true,
      message: "Draft saved successfully.",
      data: { post: hydratePost(created) },
    });
  }

  function updatePost(req, res) {
    const postId = typeof req.params.id === "string" ? req.params.id.trim() : "";
    if (!postId) {
      throw new AppError(404, "POST_NOT_FOUND", "Post not found.");
    }

    // Verify ownership before body validation so non-owners receive identical 404.
    const ownerCheck = findOwnedPost.get(postId, req.user.id);
    if (!ownerCheck) {
      throw new AppError(404, "POST_NOT_FOUND", "Post not found.");
    }

    const parsed = updateDraftSchema.parse(req.body ?? {});
    const now = new Date().toISOString();

    let inTransaction = false;
    let updated;
    try {
      db.exec("BEGIN IMMEDIATE");
      inTransaction = true;

      const existing = findOwnedPost.get(postId, req.user.id);
      if (!existing) {
        db.exec("ROLLBACK");
        inTransaction = false;
        throw new AppError(404, "POST_NOT_FOUND", "Post not found.");
      }

      if (parsed.tagIds !== undefined) {
        const invalidTagIds = findInvalidTagIds(parsed.tagIds);
        if (invalidTagIds.length > 0) {
          db.exec("ROLLBACK");
          inTransaction = false;
          throw new AppError(
            400,
            "INVALID_TAG_IDS",
            "One or more tag IDs do not exist.",
            { invalidTagIds }
          );
        }

        const previousTagIds = findTagIdsForOwnedPost
          .all(postId, req.user.id)
          .map((row) => row.tag_id);
        const nextTagSet = new Set(parsed.tagIds);

        deletePostTagsForPost.run(postId);
        for (const tagId of parsed.tagIds) {
          insertPostTag.run(postId, tagId);
        }

        // Clean up detached tags that are no longer attached to any post (matching Q5).
        for (const oldTagId of previousTagIds) {
          if (!nextTagSet.has(oldTagId)) {
            deleteUnusedTag.run(oldTagId, oldTagId);
          }
        }
      }

      updateOwnedPostContent.run(
        parsed.title ?? existing.title,
        parsed.excerpt !== undefined ? parsed.excerpt : existing.excerpt,
        parsed.content !== undefined ? parsed.content : existing.content,
        parsed.featured_image !== undefined
          ? parsed.featured_image || null
          : existing.featured_image,
        now,
        postId,
        req.user.id
      );

      updated = findOwnedPost.get(postId, req.user.id);
      db.exec("COMMIT");
      inTransaction = false;
    } catch (err) {
      if (inTransaction) {
        try {
          db.exec("ROLLBACK");
        } catch {
          // Ignore rollback failure if SQLite already closed the transaction.
        }
      }
      throw err;
    }

    res.set("Cache-Control", "private, no-store");
    res.json({
      ok: true,
      message: "Post updated successfully.",
      data: { post: hydratePost(updated) },
    });
  }

  function publishPost(req, res) {
    const postId = typeof req.params.id === "string" ? req.params.id.trim() : "";
    if (!postId) {
      throw new AppError(404, "POST_NOT_FOUND", "Post not found.");
    }

    let inTransaction = false;
    let post;
    let alreadyPublished = false;

    try {
      db.exec("BEGIN IMMEDIATE");
      inTransaction = true;

      const existing = findOwnedPost.get(postId, req.user.id);
      if (!existing) {
        db.exec("ROLLBACK");
        inTransaction = false;
        throw new AppError(404, "POST_NOT_FOUND", "Post not found.");
      }

      if (existing.status === "published") {
        // Idempotent publish: keep the original published_at and updated_at untouched.
        post = existing;
        alreadyPublished = true;
      } else {
        const validationDetails = validateReadyToPublish(existing);
        if (validationDetails.length > 0) {
          db.exec("ROLLBACK");
          inTransaction = false;
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Post is not ready to publish.",
            validationDetails
          );
        }

        const now = new Date().toISOString();
        const updateResult = publishOwnedDraft.run(now, now, postId, req.user.id);
        if (updateResult.changes === 0) {
          db.exec("ROLLBACK");
          inTransaction = false;
          throw new AppError(404, "POST_NOT_FOUND", "Post not found.");
        }

        post = findOwnedPost.get(postId, req.user.id);
      }

      db.exec("COMMIT");
      inTransaction = false;
    } catch (err) {
      if (inTransaction) {
        try {
          db.exec("ROLLBACK");
        } catch {
          // Ignore rollback failure if SQLite already ended the transaction.
        }
      }
      throw err;
    }

    res.set("Cache-Control", "private, no-store");
    res.json({
      ok: true,
      message: alreadyPublished
        ? "Post is already published."
        : "Post published successfully.",
      data: { post: hydratePost(post) },
    });
  }

  function deletePost(req, res) {
    const postId = typeof req.params.id === "string" ? req.params.id.trim() : "";
    if (!postId) {
      throw new AppError(404, "POST_NOT_FOUND", "Post not found.");
    }

    let inTransaction = false;
    try {
      db.exec("BEGIN IMMEDIATE");
      inTransaction = true;

      const attachedTags = findTagIdsForOwnedPost.all(postId, req.user.id);
      const deleteResult = deleteOwnedPost.run(postId, req.user.id);

      // Return identical 404 whether the post does not exist or belongs to another user.
      if (deleteResult.changes === 0) {
        db.exec("ROLLBACK");
        inTransaction = false;
        throw new AppError(404, "POST_NOT_FOUND", "Post not found.");
      }

      // post_tags rows were removed by ON DELETE CASCADE.
      // Remove any previously attached tag that is no longer used by any post.
      for (const { tag_id: tagId } of attachedTags) {
        deleteUnusedTag.run(tagId, tagId);
      }

      db.exec("COMMIT");
      inTransaction = false;
    } catch (err) {
      if (inTransaction) {
        try {
          db.exec("ROLLBACK");
        } catch {
          // Ignore rollback failure if transaction was already closed by SQLite.
        }
      }
      throw err;
    }

    res.set("Cache-Control", "private, no-store");
    res.json({
      ok: true,
      message: "Post deleted successfully.",
    });
  }

  return {
    listPublishedPosts,
    getPostById,
    listMyPosts,
    createPost,
    updatePost,
    publishPost,
    deletePost,
  };
}
