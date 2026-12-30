import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import jwt from "jsonwebtoken";
import { createApp } from "../src/app.js";
import { loadEnv, parseTrustProxy } from "../src/config/env.js";
import { createDatabase } from "../src/db/database.js";
import { getCsrfToken, setCsrfToken } from "../../client/src/api/client.js";

function parseCookies(response) {
  const setCookies = response.headers.getSetCookie?.() || [];
  const jar = {};
  const meta = {};

  for (const raw of setCookies) {
    const parts = raw.split(";").map((part) => part.trim());
    const [pair, ...attrs] = parts;
    const eqIndex = pair.indexOf("=");
    if (eqIndex === -1) continue;
    const name = pair.slice(0, eqIndex);
    const value = pair.slice(eqIndex + 1);
    jar[name] = value;
    meta[name] = attrs.map((attr) => attr.toLowerCase());
  }

  return { jar, meta };
}

function cookieHeader(jar) {
  return Object.entries(jar)
    .filter(([, value]) => value !== "")
    .map(([name, value]) => `${name}=${value}`)
    .join("; ");
}

async function startTestServer(options = {}) {
  const { rateLimitOptions = {}, envOverrides = {}, extendApp } = options;
  const env = loadEnv({
    nodeEnv: "test",
    dbPath: ":memory:",
    jwtSecret: crypto.randomBytes(48).toString("hex"),
    clientOrigin: "http://localhost:5173",
    cookieSecure: false,
    ...envOverrides,
  });
  const db = createDatabase(env.dbPath);
  const app = createApp({ db, env, rateLimitOptions });
  if (extendApp) {
    extendApp(app);
  }

  await new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      app.locals.__server = server;
      resolve();
    });
  });

  const server = app.locals.__server;
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  return {
    baseUrl,
    db,
    env,
    app,
    close: () =>
      new Promise((resolve) => {
        server.close(() => {
          db.close();
          resolve();
        });
      }),
  };
}

describe("BlogCraft Authentication API", () => {
  let ctx;

  before(async () => {
    ctx = await startTestServer({
      rateLimitOptions: { loginMax: 100, registerMax: 100 },
    });
  });

  after(async () => {
    await ctx.close();
  });

  it("preserves GET /api/health endpoint and sets Helmet security headers", async () => {
    const res = await fetch(`${ctx.baseUrl}/api/health`);
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.ok, true);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.equal(res.headers.get("x-frame-options"), "SAMEORIGIN");
  });

  it("registers a user, hashes password with bcrypt cost 12, sets HttpOnly 15m JWT cookie", async () => {
    const res = await fetch(`${ctx.baseUrl}/api/auth/register`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "http://localhost:5173",
      },
      body: JSON.stringify({
        name: "Alice Reader",
        email: "Alice@Example.com",
        password: "StrongPassword123!",
        confirmPassword: "StrongPassword123!",
      }),
    });

    const body = await res.json();
    assert.equal(res.status, 201);
    assert.equal(body.ok, true);
    assert.equal(body.data.user.email, "alice@example.com");
    assert.equal(body.data.user.name, "Alice Reader");
    assert.equal("password" in body.data.user, false);
    assert.equal("password_hash" in body.data.user, false);

    // Check DB stores bcrypt cost-12 hash, never plaintext
    const dbRow = ctx.db
      .prepare("SELECT email, password_hash FROM users WHERE email = ?")
      .get("alice@example.com");
    assert.ok(dbRow);
    assert.notEqual(dbRow.password_hash, "StrongPassword123!");
    assert.match(dbRow.password_hash, /^\$2[aby]\$12\$/);

    // Check cookie security attributes and 15-minute JWT expiry match
    const { jar, meta } = parseCookies(res);
    assert.ok(jar.blogcraft_token);
    assert.ok(jar.blogcraft_csrf);
    assert.ok(meta.blogcraft_token.includes("httponly"));
    assert.ok(meta.blogcraft_token.includes("samesite=lax"));
    assert.ok(meta.blogcraft_token.includes("max-age=900"));
    assert.equal(meta.blogcraft_csrf.includes("httponly"), false);

    const decoded = jwt.verify(jar.blogcraft_token, ctx.env.jwtSecret);
    assert.equal(decoded.sub, body.data.user.id);
    assert.equal(decoded.exp - decoded.iat, 15 * 60);
  });

  it("rejects duplicate email regardless of casing with 409", async () => {
    const res = await fetch(`${ctx.baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Duplicate Alice",
        email: "ALICE@example.com",
        password: "AnotherPassword123!",
        confirmPassword: "AnotherPassword123!",
      }),
    });
    const body = await res.json();
    assert.equal(res.status, 409);
    assert.equal(body.ok, false);
    assert.equal(body.error.code, "EMAIL_ALREADY_EXISTS");
  });

  it("validates registration input including confirmPassword mismatch", async () => {
    const res = await fetch(`${ctx.baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "A",
        email: "not-an-email",
        password: "short",
        confirmPassword: "different",
      }),
    });
    const body = await res.json();
    assert.equal(res.status, 400);
    assert.equal(body.ok, false);
    assert.equal(body.error.code, "VALIDATION_ERROR");
    const fields = body.error.details.map((d) => d.field);
    assert.ok(fields.includes("name"));
    assert.ok(fields.includes("email"));
    assert.ok(fields.includes("password"));
    assert.ok(fields.includes("confirmPassword"));
  });

  it("rejects multi-byte passwords exceeding bcrypt's 72 UTF-8 byte limit", async () => {
    // 20 emoji code points = 40 JS UTF-16 code units (< 72), but 80 UTF-8 bytes (> 72)
    const multiBytePassword = "🔐".repeat(20);
    assert.ok(multiBytePassword.length < 72);
    assert.ok(Buffer.byteLength(multiBytePassword, "utf8") > 72);

    const regRes = await fetch(`${ctx.baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Byte Test",
        email: "bytes@example.com",
        password: multiBytePassword,
        confirmPassword: multiBytePassword,
      }),
    });
    const regBody = await regRes.json();
    assert.equal(regRes.status, 400);
    assert.equal(regBody.ok, false);
    assert.ok(regBody.error.details.some((d) => d.field === "password"));

    // Login returns generic 401 for oversized UTF-8 password without leaking length rule
    const loginRes = await fetch(`${ctx.baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "alice@example.com",
        password: multiBytePassword,
      }),
    });
    const loginBody = await loginRes.json();
    assert.equal(loginRes.status, 401);
    assert.equal(loginBody.error.message, "Invalid email or password.");
  });

  it("returns identical generic 401 for nonexistent email and wrong password", async () => {
    const unknownRes = await fetch(`${ctx.baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "nobody@example.com",
        password: "SomePassword123!",
      }),
    });
    const unknownBody = await unknownRes.json();

    const wrongPassRes = await fetch(`${ctx.baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "alice@example.com",
        password: "WrongPassword123!",
      }),
    });
    const wrongPassBody = await wrongPassRes.json();

    assert.equal(unknownRes.status, 401);
    assert.equal(wrongPassRes.status, 401);
    assert.deepEqual(unknownBody, wrongPassBody);
    assert.equal(wrongPassBody.ok, false);
    assert.equal(wrongPassBody.error.message, "Invalid email or password.");
  });

  it("logs in, verifies /me, fails closed without Origin, enforces CSRF on logout, and clears cookies", async () => {
    const loginRes = await fetch(`${ctx.baseUrl}/api/auth/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "http://localhost:5173",
      },
      body: JSON.stringify({
        email: "alice@example.com",
        password: "StrongPassword123!",
      }),
    });
    const loginBody = await loginRes.json();
    assert.equal(loginRes.status, 200);
    assert.equal(loginBody.ok, true);

    const { jar } = parseCookies(loginRes);

    // /me fails without cookie
    const unauthMe = await fetch(`${ctx.baseUrl}/api/auth/me`);
    assert.equal(unauthMe.status, 401);

    // /me succeeds with cookie
    const authMe = await fetch(`${ctx.baseUrl}/api/auth/me`, {
      headers: { Cookie: cookieHeader(jar) },
    });
    const authMeBody = await authMe.json();
    assert.equal(authMe.status, 200);
    assert.equal(authMeBody.ok, true);
    assert.equal(authMeBody.data.user.email, "alice@example.com");

    // Cookie-authenticated mutation fails closed when Origin AND Referer are missing
    const noOriginLogout = await fetch(`${ctx.baseUrl}/api/auth/logout`, {
      method: "POST",
      headers: {
        Cookie: cookieHeader(jar),
        "X-CSRF-Token": jar.blogcraft_csrf,
      },
    });
    assert.equal(noOriginLogout.status, 403);
    assert.equal((await noOriginLogout.json()).error.code, "CSRF_ORIGIN_MISMATCH");

    // Logout rejected without CSRF token
    const badLogout = await fetch(`${ctx.baseUrl}/api/auth/logout`, {
      method: "POST",
      headers: {
        Origin: "http://localhost:5173",
        Cookie: cookieHeader(jar),
      },
    });
    assert.equal(badLogout.status, 403);

    // Logout rejected from disallowed origin
    const badOriginLogout = await fetch(`${ctx.baseUrl}/api/auth/logout`, {
      method: "POST",
      headers: {
        Origin: "https://evil.example",
        Cookie: cookieHeader(jar),
        "X-CSRF-Token": jar.blogcraft_csrf,
      },
    });
    assert.equal(badOriginLogout.status, 403);

    // Logout succeeds with matching CSRF token and origin
    const goodLogout = await fetch(`${ctx.baseUrl}/api/auth/logout`, {
      method: "POST",
      headers: {
        Origin: "http://localhost:5173",
        Cookie: cookieHeader(jar),
        "X-CSRF-Token": jar.blogcraft_csrf,
      },
    });
    const goodLogoutBody = await goodLogout.json();
    assert.equal(goodLogout.status, 200);
    assert.equal(goodLogoutBody.ok, true);

    const cleared = parseCookies(goodLogout);
    assert.equal(cleared.jar.blogcraft_token, "");
    assert.equal(cleared.jar.blogcraft_csrf, "");
  });

  it("enforces global CSRF protection on any cookie-authenticated state-changing route", async () => {
    const customCtx = await startTestServer({
      extendApp(app) {
        app.post("/api/probe-mutation", (_req, res) => {
          res.json({ ok: true });
        });
      },
    });

    try {
      const regRes = await fetch(`${customCtx.baseUrl}/api/auth/register`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:5173",
        },
        body: JSON.stringify({
          name: "CSRF User",
          email: "csrf@example.com",
          password: "StrongPassword123!",
          confirmPassword: "StrongPassword123!",
        }),
      });
      const { jar } = parseCookies(regRes);

      // Missing Origin fails closed (global middleware runs before route handler)
      const missingOrigin = await fetch(`${customCtx.baseUrl}/api/probe-mutation`, {
        method: "POST",
        headers: {
          Cookie: cookieHeader(jar),
          "X-CSRF-Token": jar.blogcraft_csrf,
        },
      });
      assert.equal(missingOrigin.status, 403);

      // Missing CSRF token rejected
      const missingCsrf = await fetch(`${customCtx.baseUrl}/api/probe-mutation`, {
        method: "POST",
        headers: {
          Origin: "http://localhost:5173",
          Cookie: cookieHeader(jar),
        },
      });
      assert.equal(missingCsrf.status, 403);
      assert.equal((await missingCsrf.json()).error.code, "CSRF_INVALID");
    } finally {
      await customCtx.close();
    }
  });

  it("blocks cross-site Sec-Fetch-Site requests even without Origin", async () => {
    const res = await fetch(`${ctx.baseUrl}/api/auth/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Sec-Fetch-Site": "cross-site",
      },
      body: JSON.stringify({
        email: "alice@example.com",
        password: "StrongPassword123!",
      }),
    });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error.code, "CSRF_ORIGIN_MISMATCH");
  });

  it("rejects tampered JWT cookie on /api/auth/me", async () => {
    const res = await fetch(`${ctx.baseUrl}/api/auth/me`, {
      headers: { Cookie: "blogcraft_token=invalid.jwt.token" },
    });
    const body = await res.json();
    assert.equal(res.status, 401);
    assert.equal(body.ok, false);
  });

  it("blocks cross-origin login requests (Origin CSRF check)", async () => {
    const res = await fetch(`${ctx.baseUrl}/api/auth/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://attacker.example",
      },
      body: JSON.stringify({
        email: "alice@example.com",
        password: "StrongPassword123!",
      }),
    });
    const body = await res.json();
    assert.equal(res.status, 403);
    assert.equal(body.ok, false);
    assert.equal(body.error.code, "CSRF_ORIGIN_MISMATCH");
  });

  it("returns 429 when login rate limit is exceeded", async () => {
    const limitedCtx = await startTestServer({
      rateLimitOptions: { loginMax: 3, loginWindowMs: 60_000 },
    });
    try {
      const statuses = [];
      for (let i = 0; i < 4; i += 1) {
        const res = await fetch(`${limitedCtx.baseUrl}/api/auth/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: "nobody@example.com",
            password: "WrongPassword123!",
          }),
        });
        statuses.push(res.status);
      }
      assert.deepEqual(statuses, [401, 401, 401, 429]);
    } finally {
      await limitedCtx.close();
    }
  });
});

describe("Security Configuration & Client CSRF Freshness", () => {
  it("enforces strong JWT_SECRET in production", () => {
    assert.throws(() => loadEnv({ nodeEnv: "production", jwtSecret: "" }), /required/i);
    assert.throws(
      () => loadEnv({ nodeEnv: "production", jwtSecret: "too-short" }),
      /at least 32 bytes/i
    );
    assert.throws(
      () => loadEnv({ nodeEnv: "production", jwtSecret: "a".repeat(64) }),
      /entropy/i
    );
    assert.throws(
      () => loadEnv({ nodeEnv: "production", jwtSecret: "abcd".repeat(16) }),
      /entropy/i
    );

    const strongSecret = crypto.randomBytes(48).toString("hex");
    const env = loadEnv({ nodeEnv: "production", jwtSecret: strongSecret });
    assert.equal(env.jwtSecret, strongSecret);
  });

  it("keeps JWT expiry and cookie maxAge derived from one config value", async () => {
    assert.throws(() => loadEnv({ jwtExpiresIn: "forever" }), /Invalid JWT_EXPIRES_IN/);
    assert.throws(() => loadEnv({ jwtExpiresIn: "-5m" }), /Invalid JWT_EXPIRES_IN/);

    const env = loadEnv({ jwtExpiresIn: "30m" });
    assert.equal(env.jwtExpiresIn, 1800);
    assert.equal(env.jwtMaxAgeMs, 1_800_000);

    const customCtx = await startTestServer({ envOverrides: { jwtExpiresIn: "30m" } });
    try {
      const res = await fetch(`${customCtx.baseUrl}/api/auth/register`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:5173",
        },
        body: JSON.stringify({
          name: "Expiry User",
          email: "expiry@example.com",
          password: "StrongPassword123!",
          confirmPassword: "StrongPassword123!",
        }),
      });
      const { jar, meta } = parseCookies(res);
      assert.ok(meta.blogcraft_token.includes("max-age=1800"));
      const decoded = jwt.verify(jar.blogcraft_token, customCtx.env.jwtSecret);
      assert.equal(decoded.exp - decoded.iat, 1800);
    } finally {
      await customCtx.close();
    }
  });

  it("enables trust proxy only when explicitly configured", async () => {
    assert.equal(parseTrustProxy(undefined), false);
    assert.equal(parseTrustProxy("false"), false);
    assert.equal(parseTrustProxy("0"), false);
    assert.equal(parseTrustProxy("1"), 1);
    assert.equal(parseTrustProxy("true"), true);
    assert.throws(() => parseTrustProxy("invalid"), /Invalid TRUST_PROXY/);

    const defaultCtx = await startTestServer();
    const proxiedCtx = await startTestServer({ envOverrides: { trustProxy: "1" } });
    try {
      assert.equal(defaultCtx.app.get("trust proxy"), false);
      assert.equal(proxiedCtx.app.get("trust proxy"), 1);
    } finally {
      await defaultCtx.close();
      await proxiedCtx.close();
    }
  });

  it("prefers live cookie over stale in-memory CSRF token across browser tabs", () => {
    const previousDocument = globalThis.document;
    try {
      globalThis.document = { cookie: "blogcraft_csrf=fresh-tab-token" };
      setCsrfToken("stale-memory-token");
      assert.equal(getCsrfToken(), "fresh-tab-token");

      // Simulate another tab logging out and clearing the cookie
      globalThis.document = { cookie: "" };
      assert.equal(getCsrfToken(), null);
    } finally {
      if (previousDocument === undefined) {
        delete globalThis.document;
      } else {
        globalThis.document = previousDocument;
      }
    }
  });
});
