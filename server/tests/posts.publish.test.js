import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import { createDatabase } from "../src/db/database.js";

const VALID_CONTENT =
  "This is a complete BlogCraft article body with more than fifty characters of useful content.";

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

async function createDraft(baseUrl, jar, { title, content }) {
  const res = await fetch(`${baseUrl}/api/posts`, {
    method: "POST",
    headers: authHeaders(jar, { "Content-Type": "application/json" }),
    body: JSON.stringify({ title, content }),
  });
  const body = await res.json();
  assert.equal(res.status, 201);
  return body.data.post;
}

describe("Publishing Permissions API (PATCH /api/posts/:id/publish)", () => {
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
      email: "alice.publish@example.com",
    });
    bob = await registerUser(baseUrl, {
      name: "Bob Other",
      email: "bob.publish@example.com",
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

  it("prevents POST /api/posts and PUT /api/posts/:id from setting status to published directly", async () => {
    const directCreate = await fetch(`${baseUrl}/api/posts`, {
      method: "POST",
      headers: authHeaders(alice.jar, { "Content-Type": "application/json" }),
      body: JSON.stringify({
        title: "Bypass Attempt",
        content: VALID_CONTENT,
        status: "published",
      }),
    });
    assert.equal(directCreate.status, 400);
    assert.equal((await directCreate.json()).error.code, "VALIDATION_ERROR");

    const draft = await createDraft(baseUrl, alice.jar, {
      title: "Draft Cannot Publish Via PUT",
      content: VALID_CONTENT,
    });
    assert.equal(draft.status, "draft");
    assert.equal(draft.published_at, null);

    const directUpdate = await fetch(`${baseUrl}/api/posts/${draft.id}`, {
      method: "PUT",
      headers: authHeaders(alice.jar, { "Content-Type": "application/json" }),
      body: JSON.stringify({
        status: "published",
      }),
    });
    assert.equal(directUpdate.status, 400);
    assert.equal((await directUpdate.json()).error.code, "VALIDATION_ERROR");

    // Confirm post stayed draft in DB
    const row = db
      .prepare("SELECT status, published_at FROM posts WHERE id = ?")
      .get(draft.id);
    assert.equal(row.status, "draft");
    assert.equal(row.published_at, null);

    // Non-owner PUT receives 404 (not 400) even when trying to pass status
    const bobPut = await fetch(`${baseUrl}/api/posts/${draft.id}`, {
      method: "PUT",
      headers: authHeaders(bob.jar, { "Content-Type": "application/json" }),
      body: JSON.stringify({ status: "published" }),
    });
    assert.equal(bobPut.status, 404);
  });

  it("returns 401 for unauthenticated PATCH /api/posts/:id/publish", async () => {
    const draft = await createDraft(baseUrl, alice.jar, {
      title: "Auth Required Draft",
      content: VALID_CONTENT,
    });

    const res = await fetch(`${baseUrl}/api/posts/${draft.id}/publish`, {
      method: "PATCH",
    });
    assert.equal(res.status, 401);
    assert.equal((await res.json()).ok, false);
  });

  it("enforces Origin and CSRF protection on PATCH /api/posts/:id/publish", async () => {
    const draft = await createDraft(baseUrl, alice.jar, {
      title: "CSRF Protected Draft",
      content: VALID_CONTENT,
    });

    const noOrigin = await fetch(`${baseUrl}/api/posts/${draft.id}/publish`, {
      method: "PATCH",
      headers: {
        Cookie: cookieHeader(alice.jar),
        "X-CSRF-Token": alice.jar.blogcraft_csrf,
      },
    });
    assert.equal(noOrigin.status, 403);

    const noCsrf = await fetch(`${baseUrl}/api/posts/${draft.id}/publish`, {
      method: "PATCH",
      headers: {
        Origin: "http://localhost:5173",
        Cookie: cookieHeader(alice.jar),
      },
    });
    assert.equal(noCsrf.status, 403);
  });

  it("returns identical 404 for unauthorized and nonexistent posts", async () => {
    const draft = await createDraft(baseUrl, alice.jar, {
      title: "Alice Private Draft",
      content: VALID_CONTENT,
    });

    const bobPublish = await fetch(`${baseUrl}/api/posts/${draft.id}/publish`, {
      method: "PATCH",
      headers: authHeaders(bob.jar),
    });
    const bobBody = await bobPublish.json();

    const missingPublish = await fetch(`${baseUrl}/api/posts/nonexistent-id/publish`, {
      method: "PATCH",
      headers: authHeaders(bob.jar),
    });
    const missingBody = await missingPublish.json();

    assert.equal(bobPublish.status, 404);
    assert.equal(missingPublish.status, 404);
    assert.deepEqual(bobBody, missingBody);

    // Ensure Alice's draft is still unpublished
    const row = db.prepare("SELECT status FROM posts WHERE id = ?").get(draft.id);
    assert.equal(row.status, "draft");
  });

  it("validates title (3-150 chars) and content (min 50 chars) before publishing", async () => {
    const shortDraft = await createDraft(baseUrl, alice.jar, {
      title: "Hi",
      content: "Too short to publish.",
    });

    const res = await fetch(`${baseUrl}/api/posts/${shortDraft.id}/publish`, {
      method: "PATCH",
      headers: authHeaders(alice.jar),
    });
    const body = await res.json();

    assert.equal(res.status, 400);
    assert.equal(body.ok, false);
    assert.equal(body.error.code, "VALIDATION_ERROR");
    const fields = body.error.details.map((d) => d.field);
    assert.ok(fields.includes("title"));
    assert.ok(fields.includes("content"));

    // Confirm status remained draft
    const row = db
      .prepare("SELECT status, published_at FROM posts WHERE id = ?")
      .get(shortDraft.id);
    assert.equal(row.status, "draft");
    assert.equal(row.published_at, null);
  });

  it("publishes a valid draft with server-controlled timestamps and preserves published_at on repeat calls", async () => {
    const draft = await createDraft(baseUrl, alice.jar, {
      title: "Ready To Publish",
      content: VALID_CONTENT,
    });

    // Attempt to spoof published_at / status in request body — server ignores body completely
    const firstRes = await fetch(`${baseUrl}/api/posts/${draft.id}/publish`, {
      method: "PATCH",
      headers: authHeaders(alice.jar, { "Content-Type": "application/json" }),
      body: JSON.stringify({
        published_at: "1999-01-01T00:00:00.000Z",
        updated_at: "1999-01-01T00:00:00.000Z",
      }),
    });
    const firstBody = await firstRes.json();

    assert.equal(firstRes.status, 200);
    assert.equal(firstBody.ok, true);
    assert.equal(firstBody.data.post.status, "published");
    assert.ok(firstBody.data.post.published_at);
    assert.notEqual(firstBody.data.post.published_at, "1999-01-01T00:00:00.000Z");
    assert.equal(firstBody.data.post.published_at, firstBody.data.post.updated_at);

    const originalPublishedAt = firstBody.data.post.published_at;
    const originalUpdatedAt = firstBody.data.post.updated_at;

    // Wait briefly so a buggy overwrite would generate a different timestamp
    await new Promise((resolve) => setTimeout(resolve, 25));

    const repeatRes = await fetch(`${baseUrl}/api/posts/${draft.id}/publish`, {
      method: "PATCH",
      headers: authHeaders(alice.jar),
    });
    const repeatBody = await repeatRes.json();

    assert.equal(repeatRes.status, 200);
    assert.equal(repeatBody.ok, true);
    assert.equal(repeatBody.message, "Post is already published.");
    assert.equal(repeatBody.data.post.status, "published");
    assert.equal(repeatBody.data.post.published_at, originalPublishedAt);
    assert.equal(repeatBody.data.post.updated_at, originalUpdatedAt);
  });
});
