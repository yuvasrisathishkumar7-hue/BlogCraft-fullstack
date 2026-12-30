import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import { createDatabase } from "../src/db/database.js";

function parseCookies(response) {
  const setCookies = response.headers.getSetCookie?.() || [];
  const jar = {};

  for (const raw of setCookies) {
    const [pair] = raw.split(";").map((part) => part.trim());
    const eqIndex = pair.indexOf("=");
    if (eqIndex === -1) continue;
    jar[pair.slice(0, eqIndex)] = pair.slice(eqIndex + 1);
  }

  return jar;
}

function cookieHeader(jar) {
  return Object.entries(jar)
    .filter(([, value]) => value !== "")
    .map(([name, value]) => `${name}=${value}`)
    .join("; ");
}

async function registerUser(baseUrl, { name, email, password = "StrongPassword123!" }) {
  const res = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "http://localhost:5173",
    },
    body: JSON.stringify({
      name,
      email,
      password,
      confirmPassword: password,
    }),
  });
  const body = await res.json();
  assert.equal(res.status, 201);
  return {
    user: body.data.user,
    jar: parseCookies(res),
  };
}

function seedPost(db, { id, userId, title, status = "published", tagIds = [] }) {
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO posts (id, user_id, title, excerpt, content, status, created_at, updated_at, published_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    userId,
    title,
    `Excerpt for ${title}`,
    `Full content for ${title}`,
    status,
    now,
    now,
    status === "published" ? now : null
  );

  const linkTag = db.prepare("INSERT INTO post_tags (post_id, tag_id) VALUES (?, ?)");
  for (const tagId of tagIds) {
    linkTag.run(id, tagId);
  }
}

function seedTag(db, { id, name, createdBy }) {
  db.prepare(`
    INSERT INTO tags (id, name, normalized_name, created_by, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(id, name, name.trim().replace(/\s+/g, " ").toLowerCase(), createdBy, new Date().toISOString());
}

describe("Post Deletion API (DELETE /api/posts/:id)", () => {
  let baseUrl;
  let db;
  let server;
  let alice;
  let bob;

  before(async () => {
    const env = loadEnv({
      nodeEnv: "test",
      dbPath: ":memory:",
      jwtSecret: crypto.randomBytes(48).toString("hex"),
      clientOrigin: "http://localhost:5173",
      cookieSecure: false,
    });
    db = createDatabase(env.dbPath);
    const app = createApp({
      db,
      env,
      rateLimitOptions: { loginMax: 100, registerMax: 100 },
    });

    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    alice = await registerUser(baseUrl, {
      name: "Alice Author",
      email: "alice.delete@example.com",
    });
    bob = await registerUser(baseUrl, {
      name: "Bob Reader",
      email: "bob.delete@example.com",
    });

    seedTag(db, { id: "tag-shared", name: "React", createdBy: alice.user.id });
    seedTag(db, { id: "tag-exclusive", name: "QuantumNotes", createdBy: alice.user.id });

    seedPost(db, {
      id: "post-alice-pub",
      userId: alice.user.id,
      title: "Alice Published Post",
      status: "published",
      tagIds: ["tag-shared", "tag-exclusive"],
    });
    seedPost(db, {
      id: "post-alice-draft",
      userId: alice.user.id,
      title: "Alice Secret Draft",
      status: "draft",
      tagIds: ["tag-shared"],
    });
    seedPost(db, {
      id: "post-bob-pub",
      userId: bob.user.id,
      title: "Bob Published Post",
      status: "published",
      tagIds: ["tag-shared"],
    });
  });

  after(async () => {
    await new Promise((resolve) => {
      server.close(() => {
        db.close();
        resolve();
      });
    });
  });

  it("GET /api/posts/mine requires auth and returns only the logged-in user's posts with tags", async () => {
    const unauth = await fetch(`${baseUrl}/api/posts/mine`);
    assert.equal(unauth.status, 401);

    const res = await fetch(`${baseUrl}/api/posts/mine`, {
      headers: { Cookie: cookieHeader(alice.jar) },
    });
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.ok, true);
    const ids = body.data.posts.map((p) => p.id).sort();
    assert.deepEqual(ids, ["post-alice-draft", "post-alice-pub"]);

    const pubPost = body.data.posts.find((p) => p.id === "post-alice-pub");
    assert.deepEqual(
      pubPost.tags.map((t) => t.name),
      ["QuantumNotes", "React"]
    );
  });

  it("returns 401 for unauthenticated DELETE requests", async () => {
    const res = await fetch(`${baseUrl}/api/posts/post-alice-pub`, {
      method: "DELETE",
    });
    const body = await res.json();
    assert.equal(res.status, 401);
    assert.equal(body.ok, false);
    assert.ok(db.prepare("SELECT id FROM posts WHERE id = ?").get("post-alice-pub"));
  });

  it("enforces Origin and CSRF protection on DELETE requests", async () => {
    const noOrigin = await fetch(`${baseUrl}/api/posts/post-alice-pub`, {
      method: "DELETE",
      headers: {
        Cookie: cookieHeader(alice.jar),
        "X-CSRF-Token": alice.jar.blogcraft_csrf,
      },
    });
    assert.equal(noOrigin.status, 403);

    const noCsrf = await fetch(`${baseUrl}/api/posts/post-alice-pub`, {
      method: "DELETE",
      headers: {
        Origin: "http://localhost:5173",
        Cookie: cookieHeader(alice.jar),
      },
    });
    assert.equal(noCsrf.status, 403);
    assert.ok(db.prepare("SELECT id FROM posts WHERE id = ?").get("post-alice-pub"));
  });

  it("returns identical 404 for unauthorized (published or draft) and nonexistent posts", async () => {
    const deleteOtherPub = await fetch(`${baseUrl}/api/posts/post-alice-pub`, {
      method: "DELETE",
      headers: {
        Origin: "http://localhost:5173",
        Cookie: cookieHeader(bob.jar),
        "X-CSRF-Token": bob.jar.blogcraft_csrf,
      },
    });
    const bodyOtherPub = await deleteOtherPub.json();

    const deleteOtherDraft = await fetch(`${baseUrl}/api/posts/post-alice-draft`, {
      method: "DELETE",
      headers: {
        Origin: "http://localhost:5173",
        Cookie: cookieHeader(bob.jar),
        "X-CSRF-Token": bob.jar.blogcraft_csrf,
      },
    });
    const bodyOtherDraft = await deleteOtherDraft.json();

    const deleteMissing = await fetch(`${baseUrl}/api/posts/does-not-exist`, {
      method: "DELETE",
      headers: {
        Origin: "http://localhost:5173",
        Cookie: cookieHeader(bob.jar),
        "X-CSRF-Token": bob.jar.blogcraft_csrf,
      },
    });
    const bodyMissing = await deleteMissing.json();

    assert.equal(deleteOtherPub.status, 404);
    assert.equal(deleteOtherDraft.status, 404);
    assert.equal(deleteMissing.status, 404);
    assert.deepEqual(bodyOtherPub, bodyMissing);
    assert.deepEqual(bodyOtherDraft, bodyMissing);

    // Ensure Alice's posts were NOT deleted
    assert.ok(db.prepare("SELECT id FROM posts WHERE id = ?").get("post-alice-pub"));
    assert.ok(db.prepare("SELECT id FROM posts WHERE id = ?").get("post-alice-draft"));
  });

  it("hard-deletes own post, cascades post_tags, keeps shared tags, removes unused tags", async () => {
    const res = await fetch(`${baseUrl}/api/posts/post-alice-pub`, {
      method: "DELETE",
      headers: {
        Origin: "http://localhost:5173",
        Cookie: cookieHeader(alice.jar),
        "X-CSRF-Token": alice.jar.blogcraft_csrf,
      },
    });
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.deepEqual(body, {
      ok: true,
      message: "Post deleted successfully.",
    });

    // Post is hard-deleted
    assert.equal(
      db.prepare("SELECT id FROM posts WHERE id = ?").get("post-alice-pub"),
      undefined
    );

    // Related post_tags rows are cascade-deleted
    const remainingLinks = db
      .prepare("SELECT * FROM post_tags WHERE post_id = ?")
      .all("post-alice-pub");
    assert.equal(remainingLinks.length, 0);

    // Unused tag is automatically deleted
    assert.equal(
      db.prepare("SELECT id FROM tags WHERE id = ?").get("tag-exclusive"),
      undefined
    );

    // Shared tag is kept and still linked to Bob's post and Alice's draft
    assert.ok(db.prepare("SELECT id FROM tags WHERE id = ?").get("tag-shared"));
    const sharedLinks = db
      .prepare("SELECT post_id FROM post_tags WHERE tag_id = ? ORDER BY post_id")
      .all("tag-shared");
    assert.deepEqual(
      sharedLinks.map((row) => row.post_id),
      ["post-alice-draft", "post-bob-pub"]
    );
  });

  it("returns 404 on repeated deletion of an already deleted post", async () => {
    const res = await fetch(`${baseUrl}/api/posts/post-alice-pub`, {
      method: "DELETE",
      headers: {
        Origin: "http://localhost:5173",
        Cookie: cookieHeader(alice.jar),
        "X-CSRF-Token": alice.jar.blogcraft_csrf,
      },
    });
    const body = await res.json();
    assert.equal(res.status, 404);
    assert.equal(body.ok, false);
    assert.equal(body.error.code, "POST_NOT_FOUND");
  });

  it("rolls back the entire deletion transaction if tag cleanup fails", async () => {
    seedTag(db, { id: "tag-rollback", name: "RollbackTag", createdBy: alice.user.id });
    seedPost(db, {
      id: "post-rollback",
      userId: alice.user.id,
      title: "Rollback Test Post",
      status: "draft",
      tagIds: ["tag-rollback"],
    });

    db.exec(`
      CREATE TRIGGER fail_tag_delete
      BEFORE DELETE ON tags
      WHEN OLD.id = 'tag-rollback'
      BEGIN
        SELECT RAISE(ABORT, 'simulated failure');
      END;
    `);

    try {
      const res = await fetch(`${baseUrl}/api/posts/post-rollback`, {
        method: "DELETE",
        headers: {
          Origin: "http://localhost:5173",
          Cookie: cookieHeader(alice.jar),
          "X-CSRF-Token": alice.jar.blogcraft_csrf,
        },
      });
      assert.equal(res.status, 500);

      // Post, post_tags link, and tag must all remain intact after rollback
      assert.ok(db.prepare("SELECT id FROM posts WHERE id = ?").get("post-rollback"));
      assert.ok(
        db
          .prepare("SELECT * FROM post_tags WHERE post_id = ? AND tag_id = ?")
          .get("post-rollback", "tag-rollback")
      );
      assert.ok(db.prepare("SELECT id FROM tags WHERE id = ?").get("tag-rollback"));
    } finally {
      db.exec("DROP TRIGGER IF EXISTS fail_tag_delete;");
    }
  });
});
