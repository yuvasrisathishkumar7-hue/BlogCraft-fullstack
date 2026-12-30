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

describe("Access to Other Users' Posts API (GET /api/posts & /:id)", () => {
  let baseUrl;
  let db;
  let server;
  let alice;
  let bob;
  let admin;
  let alicePubPost;
  let alicePercentPost;
  let aliceDraftPost;
  let csharpTag;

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
      email: "alice.private@example.com",
    });
    bob = await registerUser(baseUrl, {
      name: "Bob Reader",
      email: "bob.reader@example.com",
    });
    admin = await registerUser(baseUrl, {
      name: "Site Admin",
      email: "admin.access@example.com",
    });
    db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(admin.user.id);

    const reactTag = (
      await (
        await fetch(`${baseUrl}/api/tags`, {
          method: "POST",
          headers: authHeaders(alice.jar, { "Content-Type": "application/json" }),
          body: JSON.stringify({ name: "React" }),
        })
      ).json()
    ).data.tag;

    csharpTag = (
      await (
        await fetch(`${baseUrl}/api/tags`, {
          method: "POST",
          headers: authHeaders(alice.jar, { "Content-Type": "application/json" }),
          body: JSON.stringify({ name: "C#" }),
        })
      ).json()
    ).data.tag;

    const secretTag = (
      await (
        await fetch(`${baseUrl}/api/tags`, {
          method: "POST",
          headers: authHeaders(alice.jar, { "Content-Type": "application/json" }),
          body: JSON.stringify({ name: "SecretTag" }),
        })
      ).json()
    ).data.tag;

    // Alice published post #1
    const pubDraft = (
      await (
        await fetch(`${baseUrl}/api/posts`, {
          method: "POST",
          headers: authHeaders(alice.jar, { "Content-Type": "application/json" }),
          body: JSON.stringify({
            title: "Understanding React Hooks",
            excerpt: "A practical guide to modern hooks.",
            content: `${VALID_CONTENT} Learn useState and useEffect cleanly.`,
            tagIds: [reactTag.id],
          }),
        })
      ).json()
    ).data.post;
    alicePubPost = (
      await (
        await fetch(`${baseUrl}/api/posts/${pubDraft.id}/publish`, {
          method: "PATCH",
          headers: authHeaders(alice.jar),
        })
      ).json()
    ).data.post;

    // Alice published post #2 containing literal % and _ characters
    const pctDraft = (
      await (
        await fetch(`${baseUrl}/api/posts`, {
          method: "POST",
          headers: authHeaders(alice.jar, { "Content-Type": "application/json" }),
          body: JSON.stringify({
            title: "Achieve 100% speed_up in C#",
            content: `${VALID_CONTENT} Literal percent % and underscore _ example.`,
            tagIds: [csharpTag.id],
          }),
        })
      ).json()
    ).data.post;
    alicePercentPost = (
      await (
        await fetch(`${baseUrl}/api/posts/${pctDraft.id}/publish`, {
          method: "PATCH",
          headers: authHeaders(alice.jar),
        })
      ).json()
    ).data.post;

    // Alice secret draft
    aliceDraftPost = (
      await (
        await fetch(`${baseUrl}/api/posts`, {
          method: "POST",
          headers: authHeaders(alice.jar, { "Content-Type": "application/json" }),
          body: JSON.stringify({
            title: "Classified Roadmap",
            content: `${VALID_CONTENT} Top secret classified keyword inside draft.`,
            tagIds: [secretTag.id],
          }),
        })
      ).json()
    ).data.post;
  });

  after(async () => {
    await new Promise((resolve) => {
      server.close(() => {
        db.close();
        resolve();
      });
    });
  });

  it("returns only published posts on GET /api/posts with strict author allowlist and public cache", async () => {
    for (const headers of [
      {},
      { Cookie: cookieHeader(bob.jar) },
      { Cookie: cookieHeader(admin.jar) },
      { Cookie: cookieHeader(alice.jar) },
    ]) {
      const res = await fetch(`${baseUrl}/api/posts`, { headers });
      const body = await res.json();

      assert.equal(res.status, 200);
      assert.equal(body.ok, true);
      assert.equal(res.headers.get("cache-control"), "public, max-age=60");

      const ids = body.data.posts.map((p) => p.id).sort();
      assert.deepEqual(ids, [alicePercentPost.id, alicePubPost.id].sort());

      for (const post of body.data.posts) {
        assert.deepEqual(Object.keys(post.author).sort(), ["id", "name"]);
        assert.equal(post.author.email, undefined);
        assert.equal(post.author.role, undefined);
        assert.equal(post.author.password_hash, undefined);
        assert.equal(post.user_id, undefined);
      }
    }
  });

  it("filters published posts by q and URL-encoded tag while never leaking drafts", async () => {
    const searchDraft = await (await fetch(`${baseUrl}/api/posts?q=classified`)).json();
    assert.deepEqual(searchDraft.data.posts, []);

    const tagDraft = await (await fetch(`${baseUrl}/api/posts?tag=SecretTag`)).json();
    assert.deepEqual(tagDraft.data.posts, []);

    const searchPub = await (await fetch(`${baseUrl}/api/posts?q=useState`)).json();
    assert.deepEqual(
      searchPub.data.posts.map((p) => p.id),
      [alicePubPost.id]
    );

    const tagEncoded = await (
      await fetch(`${baseUrl}/api/posts?tag=${encodeURIComponent(csharpTag.name)}`)
    ).json();
    assert.deepEqual(
      tagEncoded.data.posts.map((p) => p.id),
      [alicePercentPost.id]
    );
  });

  it("rejects unsupported and malformed query parameters with 400 INVALID_QUERY_PARAMETER", async () => {
    for (const query of [
      "status=draft",
      `user_id=${alice.user.id}`,
      "mine=true",
      "q=react&q=hooks",
    ]) {
      const res = await fetch(`${baseUrl}/api/posts?${query}`);
      const body = await res.json();
      assert.equal(res.status, 400, `Expected 400 for ?${query}`);
      assert.equal(body.ok, false);
      assert.equal(body.error.code, "INVALID_QUERY_PARAMETER");
    }
  });

  it("escapes SQL LIKE wildcard characters (% and _) in q search", async () => {
    const pctRes = await (
      await fetch(`${baseUrl}/api/posts?q=${encodeURIComponent("100%")}`)
    ).json();
    assert.deepEqual(
      pctRes.data.posts.map((p) => p.id),
      [alicePercentPost.id]
    );

    const onlyPct = await (
      await fetch(`${baseUrl}/api/posts?q=${encodeURIComponent("%")}`)
    ).json();
    assert.deepEqual(
      onlyPct.data.posts.map((p) => p.id),
      [alicePercentPost.id]
    );

    const onlyUnderscore = await (
      await fetch(`${baseUrl}/api/posts?q=${encodeURIComponent("_")}`)
    ).json();
    assert.deepEqual(
      onlyUnderscore.data.posts.map((p) => p.id),
      [alicePercentPost.id]
    );
  });

  it("enforces GET /api/posts/:id privacy, cache headers, author allowlist, and admin restriction", async () => {
    // Anyone can read published post with public cache & strict author allowlist
    const pubRes = await fetch(`${baseUrl}/api/posts/${alicePubPost.id}`);
    const pubBody = await pubRes.json();
    assert.equal(pubRes.status, 200);
    assert.equal(pubRes.headers.get("cache-control"), "public, max-age=60");
    assert.deepEqual(Object.keys(pubBody.data.post.author).sort(), ["id", "name"]);
    assert.equal("email" in pubBody.data.post.author, false);
    assert.equal("role" in pubBody.data.post.author, false);
    assert.equal("password_hash" in pubBody.data.post.author, false);
    assert.equal(pubBody.data.post.user_id, undefined);
    assert.ok(pubBody.data.post.content.includes("useState"));

    // Author can read own draft with private, no-store cache
    const authorDraftRes = await fetch(`${baseUrl}/api/posts/${aliceDraftPost.id}`, {
      headers: { Cookie: cookieHeader(alice.jar) },
    });
    const authorDraftBody = await authorDraftRes.json();
    assert.equal(authorDraftRes.status, 200);
    assert.equal(authorDraftRes.headers.get("cache-control"), "private, no-store");
    assert.equal(authorDraftBody.data.post.id, aliceDraftPost.id);
    assert.deepEqual(Object.keys(authorDraftBody.data.post.author).sort(), ["id", "name"]);

    // Visitor, Bob, and Admin receive identical 404 for Alice's draft and missing ID
    const missingRes = await fetch(`${baseUrl}/api/posts/nonexistent-id`);
    const missingBody = await missingRes.json();
    assert.equal(missingRes.status, 404);
    assert.equal(missingBody.error.code, "POST_NOT_FOUND");

    for (const headers of [
      {},
      { Cookie: cookieHeader(bob.jar) },
      { Cookie: cookieHeader(admin.jar) },
    ]) {
      const draftRes = await fetch(`${baseUrl}/api/posts/${aliceDraftPost.id}`, {
        headers,
      });
      const draftBody = await draftRes.json();
      assert.equal(draftRes.status, 404);
      assert.deepEqual(draftBody, missingBody);
    }
  });

  it("blocks Bob and Admin from editing, publishing, or deleting Alice's draft and published posts", async () => {
    for (const actor of [bob, admin]) {
      const putDraft = await fetch(`${baseUrl}/api/posts/${aliceDraftPost.id}`, {
        method: "PUT",
        headers: authHeaders(actor.jar, { "Content-Type": "application/json" }),
        body: JSON.stringify({ title: "Tampered Draft" }),
      });
      assert.equal(putDraft.status, 404);

      const pubDraft = await fetch(`${baseUrl}/api/posts/${aliceDraftPost.id}/publish`, {
        method: "PATCH",
        headers: authHeaders(actor.jar),
      });
      assert.equal(pubDraft.status, 404);

      const delDraft = await fetch(`${baseUrl}/api/posts/${aliceDraftPost.id}`, {
        method: "DELETE",
        headers: authHeaders(actor.jar),
      });
      assert.equal(delDraft.status, 404);

      const putPub = await fetch(`${baseUrl}/api/posts/${alicePubPost.id}`, {
        method: "PUT",
        headers: authHeaders(actor.jar, { "Content-Type": "application/json" }),
        body: JSON.stringify({ title: "Tampered Published" }),
      });
      assert.equal(putPub.status, 404);

      const delPub = await fetch(`${baseUrl}/api/posts/${alicePubPost.id}`, {
        method: "DELETE",
        headers: authHeaders(actor.jar),
      });
      assert.equal(delPub.status, 404);
    }

    // Confirm Alice's draft and published posts remain completely intact
    const draftRow = db
      .prepare("SELECT title, status FROM posts WHERE id = ?")
      .get(aliceDraftPost.id);
    assert.deepEqual({ title: draftRow.title, status: draftRow.status }, {
      title: "Classified Roadmap",
      status: "draft",
    });

    const pubRow = db
      .prepare("SELECT title, status FROM posts WHERE id = ?")
      .get(alicePubPost.id);
    assert.deepEqual({ title: pubRow.title, status: pubRow.status }, {
      title: "Understanding React Hooks",
      status: "published",
    });
  });
});
