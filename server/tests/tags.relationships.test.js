import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import { createDatabase } from "../src/db/database.js";

const VALID_CONTENT =
  "This is a complete BlogCraft article body with more than fifty characters of technical content.";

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

function authHeaders(jar, extra = {}) {
  return {
    Origin: "http://localhost:5173",
    Cookie: cookieHeader(jar),
    "X-CSRF-Token": jar.blogcraft_csrf,
    ...extra,
  };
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

async function createTag(baseUrl, jar, name) {
  const res = await fetch(`${baseUrl}/api/tags`, {
    method: "POST",
    headers: authHeaders(jar, { "Content-Type": "application/json" }),
    body: JSON.stringify({ name }),
  });
  return { res, body: await res.json() };
}

describe("Tag Relationships & Permissions API", () => {
  let baseUrl;
  let db;
  let server;
  let alice;
  let bob;
  let admin;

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
      email: "alice.tags@example.com",
    });
    bob = await registerUser(baseUrl, {
      name: "Bob Author",
      email: "bob.tags@example.com",
    });
    admin = await registerUser(baseUrl, {
      name: "Site Admin",
      email: "admin.tags@example.com",
    });

    // Newly registered users must default to regular user role
    assert.equal(alice.user.role, "user");
    assert.equal(bob.user.role, "user");
    assert.equal(admin.user.role, "user");

    // Promote only the designated admin directly in DB
    db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(admin.user.id);
  });

  after(async () => {
    await new Promise((resolve) => {
      server.close(() => {
        db.close();
        resolve();
      });
    });
  });

  it("allows 0 tags on both drafts and published posts, and enforces max 10 unique tags", async () => {
    // 0 tags allowed on draft
    const zeroDraftRes = await fetch(`${baseUrl}/api/posts`, {
      method: "POST",
      headers: authHeaders(alice.jar, { "Content-Type": "application/json" }),
      body: JSON.stringify({
        title: "No Tags Draft",
        content: VALID_CONTENT,
        tagIds: [],
      }),
    });
    const zeroDraftBody = await zeroDraftRes.json();
    assert.equal(zeroDraftRes.status, 201);
    assert.deepEqual(zeroDraftBody.data.post.tags, []);

    // 0 tags allowed when published
    const pubZeroRes = await fetch(
      `${baseUrl}/api/posts/${zeroDraftBody.data.post.id}/publish`,
      { method: "PATCH", headers: authHeaders(alice.jar) }
    );
    assert.equal(pubZeroRes.status, 200);
    assert.equal((await pubZeroRes.json()).data.post.status, "published");

    // Create 11 distinct tags
    const createdTags = [];
    for (let i = 1; i <= 11; i += 1) {
      const { res, body } = await createTag(baseUrl, alice.jar, `LimitTag${i}`);
      assert.equal(res.status, 201);
      createdTags.push(body.data.tag);
    }

    // 11 distinct tags rejected
    const tooManyRes = await fetch(`${baseUrl}/api/posts`, {
      method: "POST",
      headers: authHeaders(alice.jar, { "Content-Type": "application/json" }),
      body: JSON.stringify({
        title: "Too Many Tags",
        content: VALID_CONTENT,
        tagIds: createdTags.map((t) => t.id),
      }),
    });
    assert.equal(tooManyRes.status, 400);
    assert.equal((await tooManyRes.json()).error.code, "VALIDATION_ERROR");

    // 10 unique tags (with duplicates in payload making raw length 12) succeeds after dedupe
    const tenWithDupes = [
      ...createdTags.slice(0, 10).map((t) => t.id),
      createdTags[0].id,
      createdTags[1].id,
    ];
    const okTenRes = await fetch(`${baseUrl}/api/posts`, {
      method: "POST",
      headers: authHeaders(alice.jar, { "Content-Type": "application/json" }),
      body: JSON.stringify({
        title: "Exactly Ten Unique Tags",
        content: VALID_CONTENT,
        tagIds: tenWithDupes,
      }),
    });
    const okTenBody = await okTenRes.json();
    assert.equal(okTenRes.status, 201);
    assert.equal(okTenBody.data.post.tags.length, 10);

    // Clean up unused LimitTag11 via admin delete
    const delUnused = await fetch(`${baseUrl}/api/tags/${createdTags[10].id}`, {
      method: "DELETE",
      headers: authHeaders(admin.jar),
    });
    assert.equal(delUnused.status, 200);
  });

  it("rejects nonexistent and SQL-injection tag IDs with 400 INVALID_TAG_IDS and rolls back", async () => {
    const { body: tagBody } = await createTag(baseUrl, alice.jar, "NodeJS");
    const validTagId = tagBody.data.tag.id;

    // POST rollback: no post should be created if any tagId is invalid
    const beforeCount = db.prepare("SELECT COUNT(*) AS c FROM posts").get().c;
    const badCreateRes = await fetch(`${baseUrl}/api/posts`, {
      method: "POST",
      headers: authHeaders(alice.jar, { "Content-Type": "application/json" }),
      body: JSON.stringify({
        title: "Should Roll Back",
        content: VALID_CONTENT,
        tagIds: [validTagId, "nonexistent-id", "' OR 1=1 --"],
      }),
    });
    const badCreateBody = await badCreateRes.json();
    assert.equal(badCreateRes.status, 400);
    assert.equal(badCreateBody.ok, false);
    assert.equal(badCreateBody.error.code, "INVALID_TAG_IDS");
    assert.deepEqual(badCreateBody.error.details.invalidTagIds, [
      "nonexistent-id",
      "' OR 1=1 --",
    ]);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM posts").get().c, beforeCount);

    // Create valid post with validTagId, then verify PUT rollback leaves title/tags unchanged
    const goodPostRes = await fetch(`${baseUrl}/api/posts`, {
      method: "POST",
      headers: authHeaders(alice.jar, { "Content-Type": "application/json" }),
      body: JSON.stringify({
        title: "Original Title",
        content: VALID_CONTENT,
        tagIds: [validTagId, validTagId],
      }),
    });
    const goodPost = (await goodPostRes.json()).data.post;
    assert.equal(goodPost.tags.length, 1);

    const badUpdateRes = await fetch(`${baseUrl}/api/posts/${goodPost.id}`, {
      method: "PUT",
      headers: authHeaders(alice.jar, { "Content-Type": "application/json" }),
      body: JSON.stringify({
        title: "Should Not Persist",
        tagIds: [validTagId, "missing-tag-id"],
      }),
    });
    const badUpdateBody = await badUpdateRes.json();
    assert.equal(badUpdateRes.status, 400);
    assert.equal(badUpdateBody.error.code, "INVALID_TAG_IDS");

    const dbPost = db.prepare("SELECT title FROM posts WHERE id = ?").get(goodPost.id);
    assert.equal(dbPost.title, "Original Title");
    const dbLinks = db
      .prepare("SELECT tag_id FROM post_tags WHERE post_id = ?")
      .all(goodPost.id);
    assert.deepEqual(
      dbLinks.map((r) => r.tag_id),
      [validTagId]
    );
  });

  it("auto-deletes exclusive tags when detached on PUT while preserving shared tags", async () => {
    const sharedTag = (await createTag(baseUrl, alice.jar, "SharedTag")).body.data.tag;
    const soloTag = (await createTag(baseUrl, alice.jar, "SoloTag")).body.data.tag;

    const alicePost = (
      await (
        await fetch(`${baseUrl}/api/posts`, {
          method: "POST",
          headers: authHeaders(alice.jar, { "Content-Type": "application/json" }),
          body: JSON.stringify({
            title: "Alice With Two Tags",
            content: VALID_CONTENT,
            tagIds: [sharedTag.id, soloTag.id],
          }),
        })
      ).json()
    ).data.post;

    // Bob uses the shared tag on his post
    const bobPostRes = await fetch(`${baseUrl}/api/posts`, {
      method: "POST",
      headers: authHeaders(bob.jar, { "Content-Type": "application/json" }),
      body: JSON.stringify({
        title: "Bob Using Shared Tag",
        content: VALID_CONTENT,
        tagIds: [sharedTag.id],
      }),
    });
    assert.equal(bobPostRes.status, 201);

    // Alice detaches both tags via PUT
    const updateRes = await fetch(`${baseUrl}/api/posts/${alicePost.id}`, {
      method: "PUT",
      headers: authHeaders(alice.jar, { "Content-Type": "application/json" }),
      body: JSON.stringify({ tagIds: [] }),
    });
    assert.equal(updateRes.status, 200);
    assert.deepEqual((await updateRes.json()).data.post.tags, []);

    // Solo tag was deleted automatically; shared tag was preserved
    assert.equal(db.prepare("SELECT id FROM tags WHERE id = ?").get(soloTag.id), undefined);
    assert.ok(db.prepare("SELECT id FROM tags WHERE id = ?").get(sharedTag.id));
  });

  it("enforces admin-only rename/delete and returns 409 when deleting an attached tag", async () => {
    const jsTag = (await createTag(baseUrl, alice.jar, "js")).body.data.tag;
    const otherTag = (await createTag(baseUrl, alice.jar, "TypeScript")).body.data.tag;

    // Attach jsTag to Alice's post
    const attachRes = await fetch(`${baseUrl}/api/posts`, {
      method: "POST",
      headers: authHeaders(alice.jar, { "Content-Type": "application/json" }),
      body: JSON.stringify({
        title: "JS Fundamentals",
        content: VALID_CONTENT,
        tagIds: [jsTag.id],
      }),
    });
    assert.equal(attachRes.status, 201);
    const attachedPostId = (await attachRes.json()).data.post.id;

    // CSRF enforced on tag mutations
    const noCsrf = await fetch(`${baseUrl}/api/tags`, {
      method: "POST",
      headers: {
        Origin: "http://localhost:5173",
        Cookie: cookieHeader(alice.jar),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ name: "CsrfBlocked" }),
    });
    assert.equal(noCsrf.status, 403);

    // Regular user CANNOT rename or delete tags
    const userRename = await fetch(`${baseUrl}/api/tags/${jsTag.id}`, {
      method: "PUT",
      headers: authHeaders(alice.jar, { "Content-Type": "application/json" }),
      body: JSON.stringify({ name: "JavaScript" }),
    });
    assert.equal(userRename.status, 403);

    const userDelete = await fetch(`${baseUrl}/api/tags/${otherTag.id}`, {
      method: "DELETE",
      headers: authHeaders(alice.jar),
    });
    assert.equal(userDelete.status, 403);

    // Admin CAN update casing on the same tag row ("js" -> "JS")
    const casingUpdate = await fetch(`${baseUrl}/api/tags/${jsTag.id}`, {
      method: "PUT",
      headers: authHeaders(admin.jar, { "Content-Type": "application/json" }),
      body: JSON.stringify({ name: "JS" }),
    });
    assert.equal(casingUpdate.status, 200);
    assert.equal((await casingUpdate.json()).data.tag.name, "JS");

    // Admin gets 409 when renaming to collide with another tag
    const collideRename = await fetch(`${baseUrl}/api/tags/${jsTag.id}`, {
      method: "PUT",
      headers: authHeaders(admin.jar, { "Content-Type": "application/json" }),
      body: JSON.stringify({ name: "  typescript  " }),
    });
    assert.equal(collideRename.status, 409);

    // Admin CANNOT delete a tag still attached to any post (409 CONFLICT, links kept intact)
    const conflictDelete = await fetch(`${baseUrl}/api/tags/${jsTag.id}`, {
      method: "DELETE",
      headers: authHeaders(admin.jar),
    });
    const conflictBody = await conflictDelete.json();
    assert.equal(conflictDelete.status, 409);
    assert.equal(conflictBody.error.code, "CONFLICT");
    assert.ok(
      db
        .prepare("SELECT * FROM post_tags WHERE post_id = ? AND tag_id = ?")
        .get(attachedPostId, jsTag.id)
    );

    // Admin CAN delete an unused tag
    const unusedDelete = await fetch(`${baseUrl}/api/tags/${otherTag.id}`, {
      method: "DELETE",
      headers: authHeaders(admin.jar),
    });
    assert.equal(unusedDelete.status, 200);
    assert.equal(db.prepare("SELECT id FROM tags WHERE id = ?").get(otherTag.id), undefined);
  });

  it("hides draft-only tags from public and other users until published, and counts only published posts", async () => {
    const secretTag = (await createTag(baseUrl, alice.jar, "SecretLaunch")).body.data.tag;

    const draft = (
      await (
        await fetch(`${baseUrl}/api/posts`, {
          method: "POST",
          headers: authHeaders(alice.jar, { "Content-Type": "application/json" }),
          body: JSON.stringify({
            title: "Secret Launch Article",
            content: VALID_CONTENT,
            tagIds: [secretTag.id],
          }),
        })
      ).json()
    ).data.post;

    // Public GET /api/tags MUST hide draft-only tag
    const publicBefore = await (await fetch(`${baseUrl}/api/tags`)).json();
    assert.equal(
      publicBefore.data.tags.some((t) => t.name === "SecretLaunch"),
      false
    );

    // Bob (another regular user) MUST NOT see Alice's draft-only tag
    const bobBefore = await (
      await fetch(`${baseUrl}/api/tags`, {
        headers: { Cookie: cookieHeader(bob.jar) },
      })
    ).json();
    assert.equal(
      bobBefore.data.tags.some((t) => t.name === "SecretLaunch"),
      false
    );

    // Duplicate check from Bob returns 409 WITHOUT leaking Alice's private tag casing/ID
    const bobDup = await createTag(baseUrl, bob.jar, "secretlaunch");
    assert.equal(bobDup.res.status, 409);
    assert.equal(bobDup.body.error.code, "TAG_ALREADY_EXISTS");
    assert.equal(bobDup.body.error.details, undefined);

    // Alice (owner) CAN see her own draft tag with published post_count = 0
    const aliceBefore = await (
      await fetch(`${baseUrl}/api/tags`, {
        headers: { Cookie: cookieHeader(alice.jar) },
      })
    ).json();
    const aliceTagEntry = aliceBefore.data.tags.find((t) => t.id === secretTag.id);
    assert.ok(aliceTagEntry);
    assert.equal(aliceTagEntry.post_count, 0);

    // Once Alice publishes the post, the tag becomes public with post_count = 1
    const pubRes = await fetch(`${baseUrl}/api/posts/${draft.id}/publish`, {
      method: "PATCH",
      headers: authHeaders(alice.jar),
    });
    assert.equal(pubRes.status, 200);

    const publicAfter = await (await fetch(`${baseUrl}/api/tags`)).json();
    const publicTagEntry = publicAfter.data.tags.find((t) => t.id === secretTag.id);
    assert.ok(publicTagEntry);
    assert.equal(publicTagEntry.post_count, 1);
  });
});
