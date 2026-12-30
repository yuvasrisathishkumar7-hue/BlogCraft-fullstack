import crypto from "node:crypto";
import { z } from "zod";
import { AppError } from "../utils/errors.js";
import { normalizeDisplayTagName, normalizeTagKey } from "../utils/tags.js";

const TAG_MAX_LENGTH = 40;

const tagBodySchema = z
  .object({
    name: z
      .string({ required_error: "Tag name is required." })
      .transform((value) => normalizeDisplayTagName(value))
      .refine((value) => value.length >= 1, "Tag name cannot be empty.")
      .refine(
        (value) => value.length <= TAG_MAX_LENGTH,
        `Tag name must be at most ${TAG_MAX_LENGTH} characters.`
      ),
  })
  .strict();

export function createTagsController(db) {
  const listPublicTagsStmt = db.prepare(`
    SELECT
      t.id,
      t.name,
      COUNT(CASE WHEN p.status = 'published' THEN p.id END) AS post_count
    FROM tags t
    LEFT JOIN post_tags pt ON pt.tag_id = t.id
    LEFT JOIN posts p ON p.id = pt.post_id
    GROUP BY t.id, t.name
    HAVING post_count > 0
    ORDER BY t.name COLLATE NOCASE ASC
  `);

  const listAuthorTagsStmt = db.prepare(`
    SELECT
      t.id,
      t.name,
      COUNT(DISTINCT CASE WHEN p.status = 'published' THEN p.id END) AS post_count
    FROM tags t
    LEFT JOIN post_tags pt ON pt.tag_id = t.id
    LEFT JOIN posts p ON p.id = pt.post_id
    GROUP BY t.id, t.name, t.created_by
    HAVING
      post_count > 0
      OR MAX(CASE WHEN p.user_id = ? THEN 1 ELSE 0 END) = 1
      OR t.created_by = ?
    ORDER BY t.name COLLATE NOCASE ASC
  `);

  const listAdminTagsStmt = db.prepare(`
    SELECT
      t.id,
      t.name,
      t.created_by,
      t.created_at,
      COUNT(DISTINCT CASE WHEN p.status = 'published' THEN p.id END) AS post_count,
      COUNT(DISTINCT pt.post_id) AS total_post_count
    FROM tags t
    LEFT JOIN post_tags pt ON pt.tag_id = t.id
    LEFT JOIN posts p ON p.id = pt.post_id
    GROUP BY t.id, t.name, t.created_by, t.created_at
    ORDER BY t.name COLLATE NOCASE ASC
  `);

  const findById = db.prepare(
    "SELECT id, name, normalized_name, created_by, created_at FROM tags WHERE id = ?"
  );

  const findByNormalizedName = db.prepare(
    "SELECT id, name, normalized_name, created_by FROM tags WHERE normalized_name = ?"
  );

  const findByNormalizedNameExcludingId = db.prepare(
    "SELECT id FROM tags WHERE normalized_name = ? AND id != ?"
  );

  const isTagVisibleToUser = db.prepare(`
    SELECT 1 AS visible
    FROM tags t
    LEFT JOIN post_tags pt ON pt.tag_id = t.id
    LEFT JOIN posts p ON p.id = pt.post_id
    WHERE t.id = ?
      AND (
        p.status = 'published'
        OR p.user_id = ?
        OR t.created_by = ?
      )
    LIMIT 1
  `);

  const insertTag = db.prepare(`
    INSERT INTO tags (id, name, normalized_name, created_by, created_at)
    VALUES (?, ?, ?, ?, ?)
  `);

  const updateTagStmt = db.prepare(`
    UPDATE tags
    SET name = ?, normalized_name = ?
    WHERE id = ?
  `);

  const countTagUsageStmt = db.prepare(`
    SELECT COUNT(*) AS count
    FROM post_tags
    WHERE tag_id = ?
  `);

  const deleteTagStmt = db.prepare("DELETE FROM tags WHERE id = ?");

  function listTags(req, res) {
    let tags;
    if (!req.user) {
      tags = listPublicTagsStmt.all();
    } else if (req.user.role === "admin") {
      tags = listAdminTagsStmt.all();
    } else {
      tags = listAuthorTagsStmt.all(req.user.id, req.user.id);
    }

    if (req.user) {
      res.set("Cache-Control", "private, no-store");
    }

    res.json({
      ok: true,
      data: { tags },
    });
  }

  function createTag(req, res) {
    const parsed = tagBodySchema.parse(req.body ?? {});
    const normalizedName = normalizeTagKey(parsed.name);

    const existing = findByNormalizedName.get(normalizedName);
    if (existing) {
      // Only echo existingTag details if the caller is already allowed to see that tag
      // so private draft tag casing/IDs are not leaked across accounts.
      const canReveal =
        req.user.role === "admin" ||
        Boolean(isTagVisibleToUser.get(existing.id, req.user.id, req.user.id));

      throw new AppError(
        409,
        "TAG_ALREADY_EXISTS",
        "This tag already exists.",
        canReveal ? { existingTag: { id: existing.id, name: existing.name } } : undefined
      );
    }

    const newTag = {
      id: crypto.randomUUID(),
      name: parsed.name,
      normalized_name: normalizedName,
      created_by: req.user.id,
      created_at: new Date().toISOString(),
    };

    try {
      insertTag.run(
        newTag.id,
        newTag.name,
        newTag.normalized_name,
        newTag.created_by,
        newTag.created_at
      );
    } catch (err) {
      if (
        err?.errcode === 2067 ||
        String(err?.message || "").includes("UNIQUE constraint failed")
      ) {
        throw new AppError(409, "TAG_ALREADY_EXISTS", "This tag already exists.");
      }
      throw err;
    }

    res.set("Cache-Control", "private, no-store");
    res.status(201).json({
      ok: true,
      message: "Tag created successfully.",
      data: {
        tag: {
          id: newTag.id,
          name: newTag.name,
          post_count: 0,
        },
      },
    });
  }

  function updateTag(req, res) {
    const tagId = typeof req.params.id === "string" ? req.params.id.trim() : "";
    const existing = tagId ? findById.get(tagId) : undefined;
    if (!existing) {
      throw new AppError(404, "TAG_NOT_FOUND", "Tag not found.");
    }

    const parsed = tagBodySchema.parse(req.body ?? {});
    const normalizedName = normalizeTagKey(parsed.name);

    const collision = findByNormalizedNameExcludingId.get(normalizedName, tagId);
    if (collision) {
      throw new AppError(409, "TAG_ALREADY_EXISTS", "This tag already exists.");
    }

    try {
      updateTagStmt.run(parsed.name, normalizedName, tagId);
    } catch (err) {
      if (
        err?.errcode === 2067 ||
        String(err?.message || "").includes("UNIQUE constraint failed")
      ) {
        throw new AppError(409, "TAG_ALREADY_EXISTS", "This tag already exists.");
      }
      throw err;
    }

    res.set("Cache-Control", "private, no-store");
    res.json({
      ok: true,
      message: "Tag updated successfully.",
      data: {
        tag: {
          id: tagId,
          name: parsed.name,
        },
      },
    });
  }

  function deleteTag(req, res) {
    const tagId = typeof req.params.id === "string" ? req.params.id.trim() : "";
    if (!tagId) {
      throw new AppError(404, "TAG_NOT_FOUND", "Tag not found.");
    }

    let inTransaction = false;
    try {
      db.exec("BEGIN IMMEDIATE");
      inTransaction = true;

      const existing = findById.get(tagId);
      if (!existing) {
        db.exec("ROLLBACK");
        inTransaction = false;
        throw new AppError(404, "TAG_NOT_FOUND", "Tag not found.");
      }

      const { count } = countTagUsageStmt.get(tagId);
      if (count > 0) {
        db.exec("ROLLBACK");
        inTransaction = false;
        throw new AppError(
          409,
          "CONFLICT",
          "Cannot delete a tag that is still attached to one or more posts."
        );
      }

      deleteTagStmt.run(tagId);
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
      message: "Tag deleted successfully.",
    });
  }

  return {
    listTags,
    createTag,
    updateTag,
    deleteTag,
  };
}
