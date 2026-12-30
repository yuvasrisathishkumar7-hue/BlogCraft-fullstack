# BlogCraft — Detailed Implementation Plan

> **Status:** Planning only (no application code created or modified).
> **Based on:** `project-brief.md`, `Docs/week2-pages.md`, `Docs/api-plan.md`, `Docs/blogcraft-erd/ERD.png`, `Docs/wireframes/Page 1–3.drawio.png`, and the current `client/` + `server/` scaffolding.
> **Note on file name:** The Week 2 page requirements document exists in the repo as `Docs/week2-pages.md` (referenced as `week2-planning.md` in the prompt).

---

## 1. Existing Project & Documentation Analysis

### 1.1 Current Repository Structure & Installed Stack

| Area | Current State | Details |
|------|---------------|---------|
| Runtime | Node.js `v24.13.1` | Supports ESM and native `--watch` / `node --test` |
| Root config | `.gitignore`, `.env.example`, `project-brief.md` | `.gitignore` already ignores `*.db` (indicating SQLite), `.env`, `node_modules/`, `dist/`. `.env.example` only defines `PORT=5000`. |
| Frontend (`client/`) | React `^19.3.1`, React DOM `^19.3.1`, Vite `^8.4.5`, `@vitejs/plugin-react` `^6.3.1`, `oxlint` `^1.98.0` | ESM project. `vite.config.js` already proxies `/api` → `http://localhost:5000` (`changeOrigin: true`). `App.jsx` is a starter screen; `Components/Navbar.jsx` checks `GET /api/health` and shows a green/red status badge. `index.html` title is still `"client"`. Starter `App.css` / `index.css` already use a purple accent (`#aa3bff`). No router library installed yet. |
| Backend (`server/`) | Express `^5.3.0`, `cors` `^2.8.6`, `dotenv` `^18.0.10` | ESM project. `scripts`: `start`, `dev` (`node --watch src/index.js`), placeholder `test`. `src/index.js` configures CORS, `express.json()`, and `GET /api/health`. No DB driver, auth/JWT library, password hasher, or validator installed yet. |
| Git status | `Docs/api-plan.md` is currently untracked | Existing committed docs: `docs/week2-pages.md`, `docs/wireframes/Page 1–3.drawio.png`, `docs/blogcraft-erd/ERD.png`. (On Windows, `Docs/` and `docs/` resolve to the same folder; standardize casing when committing.) |

### 1.2 Week 2 Documentation Summary

1. **`project-brief.md`**: Tech, programming, and educational blogging platform. Writers are registered users, students, and content creators. Readers are students, developers, and tech enthusiasts. Core features: registration/login, create/edit/publish posts. Additional feature: search and filter by category/topic.
2. **`Docs/week2-pages.md`**: Identifies 5 application pages:
   - Home Page (Post List)
   - Post Detail Page
   - Editor Page (Write)
   - My Posts Page
   - Login / Register Page
3. **`Docs/wireframes/`**:
   - `Page 1.drawio.png` (Home): Purple navbar (`BlogCraft` + `Home | My Posts | Write | Login`), centered search bar, 3-column post card grid (featured image, title, short description, author | date, `Read More` button), footer note *"Only published blog posts are displayed to visitors."*
   - `Page 2.drawio.png` (Post Detail): Title, author & published date, article body, right-side featured image, footer.
   - `Page 3.drawio.png` (Editor): Title input, formatting toolbar (`B I U | H1 H2 | • List 1. List | Add Image`), content textarea, `Upload Featured Image`, `Preview`, `Save Draft`, `Publish`.
4. **`Docs/blogcraft-erd/ERD.png`**: Defines 4 entities: `USER`, `POST`, `TAG`, `POST_TAG` with string IDs and timestamps on `POST`.
5. **`Docs/api-plan.md`**: Defines Auth (`register`, `login`, `logout`), Posts (`GET /api/posts`, `GET /api/posts/:id`, `POST /api/posts`, `PUT /api/posts/:id`, `DELETE /api/posts/:id`, `PATCH /api/posts/:id/publish`), Tags (`GET /api/tags`, `POST /api/tags`, `PUT /api/tags/:id`, `DELETE /api/tags/:id`), permission table, and 8 core business rules.

### 1.3 Cross-Document Gaps & Inconsistencies to Resolve

| # | Gap / Inconsistency | Where Found | Recommended Resolution |
|---|---------------------|-------------|------------------------|
| 1 | `POST` lacks `featured_image`, `excerpt`, and `published_at` | `ERD.png` vs `week2-pages.md` & Wireframes 1–3 | Add nullable `featured_image`, optional `excerpt` (auto-derived from `content` if empty), and nullable `published_at` to `posts`. |
| 2 | Missing `GET /api/auth/me` endpoint | `api-plan.md` | Add `GET /api/auth/me` so the React client can restore login state on refresh and guard protected pages. |
| 3 | Missing endpoint for **My Posts** (user's drafts + published) | `api-plan.md` vs `week2-pages.md` | Add `GET /api/posts/mine` (protected). Define it **before** `GET /api/posts/:id` so Express does not treat `"mine"` as an `:id`. |
| 4 | Missing search & tag filter params on `GET /api/posts` | `api-plan.md` vs `project-brief.md` & Wireframe 1 | Add `?q=` (keyword search across title/content/excerpt) and `?tag=` (filter by tag id or name) plus optional `?page=&limit=`. |
| 5 | `DELETE /api/tags/:id` missing from Permissions table | `api-plan.md` Sections 4 & 5 | Explicitly define tag edit/delete permission. For MVP, allow logged-in users (or restrict to `admin` role in Stretch — see #6). |
| 6 | "Authorized users" for editing tags is undefined; `USER` has no `role` column | `api-plan.md` vs `ERD.png` | For MVP: add `role TEXT NOT NULL DEFAULT 'user'` (or allow any logged-in user to create/use tags and restrict edit/delete to `admin` / owner). Decide before coding (see Section 12). |
| 7 | ERD cardinality shows mandatory-looking relationship between `POST` and `POST_TAG` | `ERD.png` | Practically, a post can have `0..*` tags and a tag can belong to `0..*` posts (junction table allows zero rows). |
| 8 | Missing wireframes for **My Posts** and **Login / Register** | `Docs/wireframes/` | Design clean, consistent layouts reusing the purple header/card aesthetic from Wireframe 1 & 3 (optional: draw wireframes before building those two pages). |
| 9 | Wireframe 2 header shows `Home \| Products \| Company \| Blog` and omits Back button | `Page 2.drawio.png` vs `week2-pages.md` | Standardize the shared `Navbar` across all pages: `BlogCraft`, `Home`, `My Posts`, `Write`, `Login/Register` (or user name + `Logout`). Add a `← Back to Posts` link and tag badges on Post Detail. |
| 10 | Express 5 compatibility | `server/package.json` (`express@^5.3.0`) | Express 5 forwards rejected promises from `async` handlers automatically to error middleware, and uses stricter route syntax (no bare `*` wildcard — use `/{*splat}` or middleware for 404). |
| 11 | Forgot Password link mentioned in `week2-pages.md` | `week2-pages.md` Page 5 | Marked as *"if implemented"* → classify as **Stretch** (requires email delivery/reset tokens). |
| 12 | Formatting toolbar (`B I U`, `H1 H2`, lists) & image upload | `Page 3.drawio.png` & `week2-pages.md` | MVP: Markdown textarea + lightweight formatting buttons (inserting Markdown syntax) + live Preview + featured image **URL** field. Stretch: local/cloud file upload (`multipart/form-data`) and inline WYSIWYG editor. |

---

## 2. Required Features: MVP vs. Stretch

### 2.1 MVP (Core Release — Required for Complete End-to-End BlogCraft)

| Category | Required MVP Features |
|----------|-----------------------|
| **Auth & Security** | Register (`name`, `email`, `password`, confirm password on UI), Login, Logout, current-user check (`/api/auth/me`), password hashing (`bcryptjs` or `scrypt`), JWT in `HttpOnly` cookie, auth middleware, owner-only authorization checks. |
| **Database** | SQLite database file (`server/data/blogcraft.db`, ignored by `*.db`), schema migrations/init script with foreign keys, `UNIQUE` constraints on `users.email` and case-insensitive `tags.name`, optional seed script with sample users, posts (draft + published), and tags. |
| **Blog Posts CRUD** | Create post (as draft or published), list published posts on Home, view single published post (or own draft), update own post, delete own post (with confirmation), list own posts (drafts + published) on My Posts. |
| **Draft & Publish** | Default/explicit `status` (`draft` \| `published`), `PATCH /api/posts/:id/publish` to publish draft and set `published_at`, drafts strictly hidden from public listing and other users (`403`/`404`). |
| **Tags** | List all tags (`GET /api/tags`), create tag (`POST /api/tags`) with duplicate prevention (case-insensitive), attach/detach tags on posts via `post_tags`, update (`PUT /api/tags/:id`) and delete (`DELETE /api/tags/:id`) tags per agreed permission rule. |
| **Frontend (5 Pages)** | Shared `Navbar` + `Footer`, Home (published cards, keyword search, tag filter chips), Post Detail (full content, image, author, date, tags, back link), Editor (title, content, Markdown formatting buttons, Preview toggle, image URL, tag selector/creator, Save Draft, Publish, edit existing post), My Posts (All/Published/Draft filter tabs, View/Edit/Publish/Delete actions), Login / Register (tabbed or paired forms with validation). |
| **UX & Reliability** | Input validation (client + server), clear inline error messages, loading & empty states, consistent JSON error envelope, API health indicator preserved or moved cleanly (e.g., subtle footer status). |
| **Testing** | Automated API integration tests covering auth, permissions, draft privacy, post CRUD, duplicate tag prevention; manual QA pass; `npm run lint` and `npm run build` passing on `client/`. |

### 2.2 Stretch Features (Post-MVP Enhancements)

- **Real Image Uploads:** `POST /api/uploads` with `multer` (file type & size validation) storing images locally in `server/uploads/` or cloud storage (Cloudinary/S3), plus inline image insertion in the editor.
- **Unpublish Post:** `PATCH /api/posts/:id/unpublish` to revert a published post back to draft.
- **Pagination / Sorting:** `?page=&limit=&sort=` on `GET /api/posts` and `GET /api/posts/mine`.
- **Rich Text / Full Markdown Rendering:** Safe sanitized HTML rendering (e.g., `react-markdown` + `rehype-sanitize`) with code syntax highlighting (great fit for a tech/programming blog).
- **Role-Based Tag Moderation:** `role` column (`user` \| `admin`) so only admins can rename/delete shared tags while any logged-in user can create/attach them.
- **Forgot / Reset Password Flow:** Time-limited reset token + email service.
- **Author Profiles & Reading Time:** Public author page (`/authors/:id`), bio/avatar, estimated read time.
- **Reader Engagement:** Comments, likes/bookmarks, view counts.
- **Accessibility & Polish:** Dark mode toggle, skeleton loaders, toast notifications, responsive mobile drawer navbar.

---

## 3. Target Architecture & Folder Structure

```mermaid
flowchart LR
  Browser["React SPA (Vite :5173)"] -->|"/api/* (Vite dev proxy + HttpOnly cookie)"| Express["Express 5 REST API (:5000)"]
  Express --> Middleware["CORS · JSON · Cookie · Auth · Validator · Error Handler"]
  Middleware --> Routes["Routes: /auth · /posts · /tags · /health"]
  Routes --> Services["Controllers / Services"]
  Services --> DB[("SQLite DB (blogcraft.db)")]
```

Proposed target layout (for future implementation — **not created yet**):

```text
BlogCraft-fullstack/
├── .env.example                 # PORT, DB_PATH, JWT_SECRET, JWT_EXPIRES_IN, CLIENT_ORIGIN
├── Docs/
│   ├── api-plan.md
│   ├── plan.md                  # This document
│   ├── week2-pages.md
│   ├── blogcraft-erd/ERD.png
│   └── wireframes/Page 1–3.drawio.png
├── server/
│   ├── package.json
│   ├── data/                    # blogcraft.db (gitignored via *.db)
│   ├── src/
│   │   ├── index.js             # Entry point (loads env, mounts app, listens)
│   │   ├── app.js               # Express app factory (enables easy testing)
│   │   ├── config/env.js        # Validated env config
│   │   ├── db/
│   │   │   ├── database.js      # SQLite connection & PRAGMA foreign_keys = ON
│   │   │   ├── schema.sql       # CREATE TABLE statements & indexes
│   │   │   ├── init.js          # Runs schema.sql safely (idempotent)
│   │   │   └── seed.js          # Sample users, tags, draft & published posts
│   │   ├── middleware/
│   │   │   ├── auth.js          # requireAuth & optionalAuth
│   │   │   ├── validate.js      # Reusable request validation helper
│   │   │   └── errorHandler.js  # 404 handler + central JSON error handler
│   │   ├── routes/
│   │   │   ├── auth.routes.js
│   │   │   ├── posts.routes.js
│   │   │   └── tags.routes.js
│   │   ├── controllers/
│   │   │   ├── auth.controller.js
│   │   │   ├── posts.controller.js
│   │   │   └── tags.controller.js
│   │   └── utils/
│   │       ├── errors.js        # AppError class (statusCode, code, message, details)
│   │       ├── jwt.js           # signToken / verifyToken helpers
│   │       ├── password.js      # hash / verify password helpers
│   │       └── slug.js          # Tag normalization / excerpt helper
│   └── tests/
│       └── api.test.js          # Integration tests (auth, posts, drafts, tags)
└── client/
    ├── index.html               # Update <title> to "BlogCraft"
    ├── vite.config.js           # Existing /api proxy to http://localhost:5000
    └── src/
        ├── main.jsx
        ├── App.jsx              # Router + AuthProvider + Layout
        ├── index.css            # Design tokens matching wireframe purple theme
        ├── api/
        │   ├── client.js        # fetch wrapper (credentials: 'include', error parsing)
        │   ├── auth.js
        │   ├── posts.js
        │   └── tags.js
        ├── context/
        │   └── AuthContext.jsx  # current user, login, register, logout, loading
        ├── Components/
        │   ├── Navbar.jsx       # Updated nav links + auth state (Login vs user/Logout)
        │   ├── Footer.jsx
        │   ├── PostCard.jsx
        │   ├── SearchBar.jsx
        │   ├── TagFilterBar.jsx
        │   ├── TagSelector.jsx
        │   ├── MarkdownToolbar.jsx
        │   ├── ProtectedRoute.jsx
        │   ├── ConfirmModal.jsx
        │   └── StatusBadge.jsx  # Draft / Published badge
        ├── pages/
        │   ├── HomePage.jsx
        │   ├── PostDetailPage.jsx
        │   ├── EditorPage.jsx
        │   ├── MyPostsPage.jsx
        │   ├── AuthPage.jsx
        │   └── NotFoundPage.jsx
        └── utils/
            ├── formatDate.js
            └── validateForms.js
```

> Keeping `app.js` separate from `index.js` lets automated tests import the Express app directly against a temporary/in-memory SQLite database without port conflicts.

---

## 4. Database Design & Implementation Plan

### 4.1 Database Choice

**Recommended:** **SQLite**
- Matches `*.db` already present in `.gitignore`.
- Zero external server setup (easy for local development and evaluation).
- Supports foreign keys, transactions, `UNIQUE` indexes, and `COLLATE NOCASE`.
- **Driver options:**
  - `better-sqlite3` (mature, synchronous, simple API — recommended if native build works on Windows/Node 24).
  - **Built-in `node:sqlite` (`DatabaseSync`)** (zero native dependency install, already available in Node `v24.13.1`, though still marked experimental — verify flag/warning behavior before choosing).

### 4.2 Reconciled ERD

```mermaid
erDiagram
  USERS ||--o{ POSTS : "writes"
  POSTS ||--o{ POST_TAGS : "has"
  TAGS  ||--o{ POST_TAGS : "applied_to"

  USERS {
    text id PK "UUID"
    text name "NOT NULL"
    text email UK "NOT NULL, NOCASE"
    text password_hash "NOT NULL"
    text role "DEFAULT 'user'"
    text created_at "ISO-8601 UTC"
  }

  POSTS {
    text id PK "UUID"
    text user_id FK "NOT NULL -> users.id"
    text title "NOT NULL"
    text excerpt "NULLABLE (auto-generated fallback)"
    text content "NOT NULL"
    text featured_image "NULLABLE URL"
    text status "CHECK ('draft','published')"
    text created_at "ISO-8601 UTC"
    text updated_at "ISO-8601 UTC"
    text published_at "NULLABLE ISO-8601 UTC"
  }

  TAGS {
    text id PK "UUID"
    text name UK "NOT NULL, NOCASE"
    text created_by FK "NULLABLE -> users.id"
    text created_at "ISO-8601 UTC"
  }

  POST_TAGS {
    text post_id PK, FK "-> posts.id ON DELETE CASCADE"
    text tag_id PK, FK "-> tags.id ON DELETE CASCADE"
  }
```

### 4.3 Schema Implementation Details

- Always execute `PRAGMA foreign_keys = ON;` when opening a SQLite connection (SQLite disables FK enforcement per connection by default).
- Enable `PRAGMA journal_mode = WAL;` for better concurrent read/write behavior.
- Use `TEXT` UUIDs (`crypto.randomUUID()`) to stay aligned with the `string id` types in `ERD.png`.
- Enforce data integrity in the database layer (not just JS):
  - `email TEXT NOT NULL UNIQUE COLLATE NOCASE` on `users`.
  - `name TEXT NOT NULL UNIQUE COLLATE NOCASE` on `tags` (guarantees rule #6: no duplicate tags even with `"React"` vs `"react"`).
  - `status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published'))` on `posts`.
  - Composite primary key `PRIMARY KEY (post_id, tag_id)` on `post_tags` with `ON DELETE CASCADE` on both FKs so deleting a post or tag cleans up links automatically.
- Add helpful indexes:
  - `idx_posts_status_published_at ON posts (status, published_at DESC)` (fast Home feed).
  - `idx_posts_user_id ON posts (user_id, updated_at DESC)` (fast My Posts feed).
  - `idx_post_tags_tag_id ON post_tags (tag_id)` (fast tag filtering).
- Use transactions when creating/updating a post together with its `post_tags` rows so partial updates never occur.
- Write `src/db/init.js` to run `schema.sql` using `CREATE TABLE IF NOT EXISTS` (safe on every boot).
- Write `src/db/seed.js` with idempotent sample data (2 demo users with hashed passwords, 6–8 tech/education tags, ~6 published posts, ~2 drafts) so the UI can be validated immediately.

---

## 5. Backend Development Plan (Node.js + Express 5)

### 5.1 Core Middleware & Infrastructure

1. **Environment config (`config/env.js`)**: Load `.env` via `dotenv`, validate `PORT`, `DB_PATH`, `JWT_SECRET` (fail fast if missing in non-dev or warn clearly with dev default), `JWT_EXPIRES_IN` (e.g., `7d`), `CLIENT_ORIGIN` (e.g., `http://localhost:5173`).
2. **CORS**: Configure `cors({ origin: CLIENT_ORIGIN, credentials: true })` so cookies work seamlessly across dev origins if not using the proxy, and remain safe.
3. **Body & Cookie parsing**: `express.json({ limit: "1mb" })`, `cookie-parser`.
4. **Auth middleware (`middleware/auth.js`)**:
   - `requireAuth`: Reads JWT from `HttpOnly` cookie (name e.g. `blogcraft_token`). Verifies signature & expiry, looks up user (`id`, `name`, `email`, `role` — **never** `password_hash`), attaches `req.user`. Returns `401` if missing/invalid/expired.
   - `optionalAuth`: Same token check, but silently continues with `req.user = null` if absent/invalid. Used by `GET /api/posts/:id` so authors can view their own drafts while visitors only see published posts.
5. **Validation (`middleware/validate.js`)**: Use `zod` (or manual validators) to strictly validate `body`, `params`, and `query` per rule #7. Strip unexpected fields (prevents mass assignment, e.g., overriding `user_id` or `role`).
6. **Error Handling (`middleware/errorHandler.js`)**:
   - Standard JSON response shape:
     - Success: `{ ok: true, data: ... }` (or resource keys directly — pick one convention and apply consistently; keeping `ok: true` aligns with existing `GET /api/health`).
     - Error: `{ ok: false, error: { code: "VALIDATION_ERROR", message: "...", details: [...] } }`.
   - Map SQLite `UNIQUE` constraint errors to `409 Conflict` with clear messages (duplicate email, duplicate tag).
   - Never leak stack traces or SQL internals in responses.
   - Add a 404 fallback middleware (compatible with Express 5) returning JSON `404`.
7. **Security hardening basics**:
   - `helmet` for safe HTTP headers.
   - `express-rate-limit` on `/api/auth/login` and `/api/auth/register`.
   - Validate `featured_image` URL scheme (`http://` or `https://` only; reject `javascript:`).
   - Parameterized SQL queries everywhere (zero string concatenation).

### 5.2 User Registration & Login (`/api/auth`)

- **Password hashing**: `bcryptjs` (cost factor 10–12) or Node's built-in `crypto.scrypt` with random per-user salt + `crypto.timingSafeEqual`.
- **Registration (`POST /api/auth/register`)**:
  - Validate `name` (2–80 chars, trimmed), `email` (valid format, lowercased/trimmed), `password` (min 8 chars).
  - Check uniqueness (and handle DB `UNIQUE` race → `409 Conflict`).
  - Hash password, insert user, sign JWT, set `HttpOnly`, `SameSite=Lax`, `Secure` (in production) cookie.
  - Return `201` with safe user object (`id`, `name`, `email`, `role`, `created_at`).
- **Login (`POST /api/auth/login`)**:
  - Validate `email`, `password`.
  - Look up user; compare password hash; return generic `401 Invalid email or password` for both missing user and wrong password (prevents email enumeration).
  - Issue cookie and return `200` with safe user object.
- **Logout (`POST /api/auth/logout`)**:
  - Clear auth cookie using matching cookie options (`httpOnly`, `sameSite`, `path`, `secure`). Return `200`.
- **Current User (`GET /api/auth/me`)**:
  - Uses `requireAuth`. Returns `200` with `{ user: req.user }` or `401`.

### 5.3 Blog Post CRUD Operations (`/api/posts`)

- **List Published Posts (`GET /api/posts`)** — Public:
  - Always filter `WHERE p.status = 'published'`. Never return drafts here.
  - Optional query params:
    - `?q=` keyword match across `title`, `excerpt`, `content` (parameterized `LIKE`, escaping `%`/`_`).
    - `?tag=` filter by tag name (case-insensitive) or tag ID via `post_tags` join.
  - Join `users` for author `{ id, name }` and aggregate attached `tags: [{ id, name }]`.
  - Order by `published_at DESC, created_at DESC`.
- **List My Posts (`GET /api/posts/mine`)** — Auth required:
  - Register this route **before** `GET /api/posts/:id`.
  - Filter `WHERE p.user_id = req.user.id`.
  - Optional `?status=draft|published` and `?q=` filter.
  - Order by `updated_at DESC`.
- **View Single Post (`GET /api/posts/:id`)** — `optionalAuth`:
  - Fetch post with author + tags. Return `404` if not found.
  - If `post.status === 'draft'`, require `req.user && req.user.id === post.user_id`; otherwise return `404` (preferred so draft IDs cannot be probed) or `403` (consistent with permission spec — document chosen code clearly).
- **Create Post (`POST /api/posts`)** — Auth required:
  - Validate `title` (required, 3–150 chars), `content` (required, non-empty), optional `excerpt` (auto-trimmed from content if omitted, max 300 chars), optional `featured_image` (valid `http/https` URL or empty/null), optional `status` (`'draft'` default or `'published'`), optional `tagIds` (array of valid tag IDs).
  - Verify all supplied `tagIds` exist (`400` if any invalid).
  - Derive `user_id` strictly from `req.user.id` (never trust body).
  - Set `created_at`, `updated_at`, and `published_at` (set immediately if created as `'published'`, else `null`).
  - Insert post + `post_tags` rows inside one SQLite transaction.
  - Return `201` with created post (including author & tags).
- **Update Post (`PUT /api/posts/:id`)** — Auth required, author only:
  - Load post → `404` if missing → `403` if `post.user_id !== req.user.id`.
  - Validate updatable fields (`title`, `content`, `excerpt`, `featured_image`, `status`, `tagIds`).
  - If `status` transitions `draft` → `published` and `published_at` is null, set `published_at`.
  - Always refresh `updated_at`.
  - Replace `post_tags` inside a transaction when `tagIds` is provided.
  - Return `200` with updated post.
- **Delete Post (`DELETE /api/posts/:id`)** — Auth required, author only:
  - Load post → `404` if missing → `403` if `post.user_id !== req.user.id`.
  - Delete post (`ON DELETE CASCADE` removes `post_tags`).
  - Return `200` (or `204` — `200` with `{ ok: true, data: { deletedId } }` matches frontend JSON parsing consistently).

### 5.4 Draft & Publish Functionality

- Drafts are saved with `status = 'draft'` and `published_at = null`.
- Dedicated endpoint **`PATCH /api/posts/:id/publish`** — Auth required, author only:
  - Load post → `404` if missing → `403` if `post.user_id !== req.user.id`.
  - Reject or return idempotently if already published (recommended: idempotent `200` returning existing post, or `409 Conflict` if business rule prefers strict transition).
  - Verify post still has non-empty `title` and `content` before publishing.
  - Update `status = 'published'`, `published_at = now`, `updated_at = now`.
  - Return `200` with updated post.
- Visibility guarantee:
  - `GET /api/posts` always enforces `status = 'published'`.
  - `GET /api/posts/:id` blocks non-owners from reading drafts.
  - `GET /api/posts/mine` strictly scopes to `req.user.id`.
- *(Stretch)* `PATCH /api/posts/:id/unpublish` to move a post back to draft.

### 5.5 Tag Management (`/api/tags`)

- Normalization rule: trim whitespace, collapse repeated internal spaces, reject empty or >40-char names. Store display name; enforce uniqueness case-insensitively (`COLLATE NOCASE`).
- **List Tags (`GET /api/tags`)** — Public:
  - Return all tags ordered alphabetically with published post count (helpful for filter chips).
- **Create Tag (`POST /api/tags`)** — Auth required:
  - Validate `name`. Check duplicate case-insensitively → `409 Conflict` with `"Tag already exists"`.
  - Insert with `created_by = req.user.id`, return `201`.
- **Update Tag (`PUT /api/tags/:id`)** — Auth required (see Section 12 decision on creator/admin permission):
  - Validate tag exists (`404`), check new name uniqueness excluding current ID (`409`).
  - Update and return `200`.
- **Delete Tag (`DELETE /api/tags/:id`)** — Auth required (same permission rule as Update):
  - Verify tag exists (`404`), delete (`post_tags` cleaned up via `ON DELETE CASCADE`), return `200`.

---

## 6. Reconciled API Contract

| Method | Endpoint | Auth | Permission | Status | Source |
|--------|----------|------|------------|--------|--------|
| GET | `/api/health` | No | Everyone | Existing | `server/src/index.js` |
| POST | `/api/auth/register` | No | Everyone | Planned | `Docs/api-plan.md` |
| POST | `/api/auth/login` | No | Everyone | Planned | `Docs/api-plan.md` |
| POST | `/api/auth/logout` | No/Yes | Signed-in user | Planned | `Docs/api-plan.md` |
| GET | `/api/auth/me` | Yes | Signed-in user | **Added gap** | Needed for React session restore |
| GET | `/api/posts` | No | Everyone (published only; `?q=&tag=`) | Planned + query params | `Docs/api-plan.md` + `project-brief.md` |
| GET | `/api/posts/mine` | Yes | Logged-in user (own drafts + published) | **Added gap** | Needed for My Posts page |
| GET | `/api/posts/:id` | Optional | Everyone if published; author only if draft | Planned | `Docs/api-plan.md` |
| POST | `/api/posts` | Yes | Logged-in users | Planned | `Docs/api-plan.md` |
| PUT | `/api/posts/:id` | Yes | Post author only | Planned | `Docs/api-plan.md` |
| DELETE | `/api/posts/:id` | Yes | Post author only | Planned | `Docs/api-plan.md` |
| PATCH | `/api/posts/:id/publish` | Yes | Post author only | Planned | `Docs/api-plan.md` |
| PATCH | `/api/posts/:id/unpublish` | Yes | Post author only | **Stretch** | Optional reversal |
| GET | `/api/tags` | No | Everyone | Planned | `Docs/api-plan.md` |
| POST | `/api/tags` | Yes | Logged-in users | Planned | `Docs/api-plan.md` |
| PUT | `/api/tags/:id` | Yes | Authorized users (see Sec. 12) | Planned | `Docs/api-plan.md` |
| DELETE | `/api/tags/:id` | Yes | Authorized users (see Sec. 12) | Planned | `Docs/api-plan.md` |

---

## 7. Frontend Development Plan (React 19 + Vite 8)

### 7.1 Dependencies & Styling Setup

- **Add `react-router-dom`** (routing across all 5 pages + `/editor/:id` + 404).
- **Optional MVP/Stretch:** `react-markdown` (safe Markdown rendering without `dangerouslySetInnerHTML`) for Post Detail & Editor Preview.
- **Design system (`src/index.css`)**: Replace Vite starter layout styles (`text-align: center`, fixed `.hero` rules in `App.css`) with clean CSS variables matching the lavender/purple theme in `Docs/wireframes/Page 1–3.drawio.png` (header purple, soft lavender page background, card containers, high-contrast buttons and readable dark text, responsive grid breakpoints for desktop 3-col → tablet 2-col → mobile 1-col).
- Update `client/index.html` `<title>` to `BlogCraft`.

### 7.2 Routes & Page Requirements

| Route | Page Component | Access | Key Elements & Features |
|-------|----------------|--------|-------------------------|
| `/` | `HomePage` | Public | `SearchBar` (debounced `?q=` search), `TagFilterBar` (chips calling `?tag=`), responsive 3-column `PostCard` grid (featured image or clean fallback placeholder, title, excerpt, author name, formatted published date, tags, `Read More` link), loading/empty/error states, *"Only published blog posts are displayed to visitors."* note. |
| `/posts/:id` | `PostDetailPage` | Public (published) / Author (draft) | `← Back to Home` link, title, author name, published date (or `Draft` badge + quick `Edit`/`Publish` buttons if viewed by owner), tags, featured image, full article content, error state for `404`/`403`. |
| `/write` | `EditorPage` (Create mode) | Protected | Title input, featured image URL input (with live thumbnail preview), `TagSelector` (pick existing tags + inline "Create Tag" input), `MarkdownToolbar` (`B`, `I`, `H1`, `H2`, bullet list, numbered list, link/image markdown), content textarea, `Preview` toggle (shows formatted article as it will appear), `Save Draft` button (`status: 'draft'`), `Publish` button (`status: 'published'`), inline validation & unsaved-changes guard. |
| `/editor/:id` | `EditorPage` (Edit mode) | Protected (author only) | Loads post from `GET /api/posts/:id`, verifies ownership, pre-populates fields & selected tags, saves via `PUT /api/posts/:id`, shows `Publish` action (`PATCH /api/posts/:id/publish`) when editing a draft. |
| `/my-posts` | `MyPostsPage` | Protected | Header + `+ Write New Post` button, filter tabs (`All` / `Published` / `Drafts`), optional search box, list/table/cards of user's own posts showing `StatusBadge`, updated/published date, tags, and actions: `View`, `Edit`, `Publish` (drafts only), `Delete` (opens `ConfirmModal`). Also optional simple tag management panel if included in MVP. |
| `/login` (and `/register`) | `AuthPage` | Public (redirects to `/my-posts` if signed in) | Tab switcher between **Login** and **Register**. Register: `Name`, `Email`, `Password`, `Confirm Password`, client validation (email format, password ≥ 8 chars, match check). Login: `Email`, `Password`, clear error banner for invalid credentials. *(Forgot Password link deferred as Stretch.)* |
| `*` | `NotFoundPage` | Public | Clean 404 screen with link back to `/`. |

### 7.3 Shared Components & Context

- **`AuthContext`**: Holds `{ user, isAuthenticated, loading, login, register, logout, refreshUser }`. Calls `GET /api/auth/me` once on app mount.
- **`ProtectedRoute`**: While `loading` is true, renders a lightweight loading indicator; if unauthenticated, redirects to `/login` preserving the intended path (`state={{ from: location }}`).
- **`Navbar`**: Unified across all pages (fixing the Wireframe 2 inconsistency): `BlogCraft` brand link, `Home`, `My Posts` (when logged in), `Write`, and either `Login / Register` or user's name + `Logout`. Retain a subtle API status indicator in the footer or dev badge so the existing health-check verification isn't lost.
- **`Footer`**: Clean copyright and links matching Wireframe 2 footer layout.

---

## 8. Frontend & Backend API Integration Plan

1. **Proxy & Cookies**:
   - Keep Vite's existing `/api` → `http://localhost:5000` proxy in `client/vite.config.js` so frontend and backend share the same origin during development.
   - All frontend requests go through a single helper `client/src/api/client.js` using `credentials: "include"`, `Content-Type: application/json` (when sending a body), and uniform JSON + HTTP status error extraction into a custom `ApiError` (`status`, `code`, `message`, `details`).
2. **Global Auth Expiry Handling**:
   - When a protected API returns `401` during an active session, clear `AuthContext` user state and redirect cleanly to `/login` (except during initial `/api/auth/me` probe on public pages).
3. **Feature Integration Flow**:
   - **Home**: URL search params (`useSearchParams`) drive `?q=` and `?tag=` so filtered views are shareable and survive refresh; debounce keyword typing (~300ms) and cancel stale requests via `AbortController`.
   - **Auth**: Register/Login response updates `AuthContext.user` immediately and navigates to `location.state.from` or `/my-posts`. Logout calls `POST /api/auth/logout`, clears user state, and navigates to `/`.
   - **Editor**: Loads `GET /api/tags` on mount; creating a new tag inline appends it to the list and auto-selects it. Saving a draft routes to `/my-posts` (or updates URL to `/editor/:id` with a "Draft saved" confirmation); publishing routes to `/posts/:id`.
   - **My Posts**: `Publish` action calls `PATCH /api/posts/:id/publish` and refreshes/updates the item in state; `Delete` waits for server `200` before removing the card (avoids hiding failed deletes).
4. **Error & Empty States**:
   - Map backend `400` field errors directly under matching inputs where possible.
   - Show clear states for: backend offline (network error), no published posts matching search/tag, no drafts yet in My Posts, invalid/private post ID.
5. **Preventing Double Submissions**:
   - Disable `Save Draft`, `Publish`, `Delete`, `Login`, and `Register` buttons while their request is in flight.

---

## 9. Testing & Validation Plan

### 9.1 Automated Backend Tests (`server/tests/api.test.js`)

Use Node.js's built-in test runner (`node --test`, included in Node 24) + `supertest` (or native `fetch` against ephemeral port `0`) using a fresh temp/in-memory SQLite DB per test suite.

| Test Area | Key Scenarios |
|-----------|---------------|
| Health | `GET /api/health` returns `200` with `{ ok: true }`. |
| Auth | Register succeeds (`201`, sets `HttpOnly` cookie, omits `password_hash`); duplicate email (different case) → `409`; weak password / invalid email → `400`; login valid → `200`; login wrong password / unknown user → generic `401`; `/api/auth/me` returns `401` without cookie and `200` with cookie; logout clears cookie. |
| Posts CRUD & Draft Privacy | Public `GET /api/posts` returns only `published` posts; unauthenticated `POST`/`PUT`/`DELETE`/`PATCH /publish`/`GET /mine` → `401`; user A creates draft → hidden from `GET /api/posts`, hidden from user B on `GET /api/posts/:id`, visible to user A on `GET /api/posts/mine` and `GET /api/posts/:id`; user B cannot edit/delete/publish user A's post (`403`); user A publishes via `PATCH /api/posts/:id/publish` → now visible on `GET /api/posts` with `published_at` set; user A deletes post → gone and `post_tags` cleaned up. |
| Search & Filtering | `?q=` matches title/content case-insensitively and still excludes drafts; `?tag=` filters properly; SQL injection / `%` wildcard characters handled safely. |
| Tags | `GET /api/tags` public; unauthenticated `POST /api/tags` → `401`; duplicate tag (`"React"` then `"react"`) → `409`; create/update/delete follows agreed permission rule; attaching invalid `tagIds` to post → `400`. |
| Validation & Errors | Malformed payloads, `javascript:` image URL, oversized content, mass-assignment attempt (`user_id` or `role` in body), unknown route → `404` JSON. |

### 9.2 Frontend Quality & Build Checks

- Run `npm run lint` (`oxlint`) in `client/` with zero errors.
- Run `npm run build` in `client/` to verify production bundling succeeds.
- Optionally add basic component tests later (`vitest` + `@testing-library/react` as Stretch).

### 9.3 Manual End-to-End QA Checklist

1. Start backend (`server`: `npm run dev`) and frontend (`client`: `npm run dev`) together.
2. As **Visitor** (logged out): verify Home shows only seeded published posts, search & tag filter work, opening a published post works, opening `/write` or `/my-posts` redirects to `/login`, opening a draft URL shows not found/denied.
3. As **User A**: register a new account, verify persistence across browser refresh (`GET /api/auth/me`), create a new tag, write a post with Markdown formatting + image URL + tag, preview it, **Save Draft**, verify it appears in My Posts (Drafts) and **not** on Home.
4. Edit the draft, **Publish** it, confirm it now appears on Home and Post Detail with the correct author and published date.
5. As **User B** (incognito/second browser): verify User A's published post is readable, User A's unpublished drafts are inaccessible, and User B has no Edit/Delete controls on User A's posts (and direct API calls return `403`).
6. Verify responsive layout on desktop (~1280px), tablet (~768px), and mobile (~375px).
7. Verify duplicate tag error, invalid login error, password mismatch validation, delete confirmation modal, and logout clearing session.

---

## 10. Order of Implementation & Task Dependencies

### 10.1 Dependency Graph

```mermaid
flowchart TD
  T0["Phase 0: Docs & Decisions Alignment"] --> T1["Phase 1: Backend & Env Foundation"]
  T1 --> T2["Phase 2: Database Schema, Init & Seed"]
  T2 --> T3["Phase 3: Auth API & Middleware"]
  T3 --> T4["Phase 4: Tags API"]
  T3 --> T5["Phase 5: Posts CRUD & Draft/Publish API"]
  T4 --> T5
  T4 --> T6["Phase 6: Backend Tests & API Verification"]
  T5 --> T6

  T0 --> F1["Phase 7: Frontend Foundation, Router & Layout"]
  T3 --> F2["Phase 8: API Client & Auth Context"]
  F1 --> F2
  F2 --> F3["Phase 9: Auth & Protected Route Pages"]
  F2 --> F4["Phase 10: Home & Post Detail Pages"]
  T5 --> F4
  F3 --> F5["Phase 11: Editor & My Posts Pages"]
  T4 --> F5
  T5 --> F5

  T6 --> Q1["Phase 12: Full Integration QA, Polish & Walkthrough"]
  F4 --> Q1
  F5 --> Q1
```

### 10.2 Phased Task Table

| Phase | Task IDs | Development Tasks | Depends On | Key Deliverable / Exit Criteria |
|-------|----------|-------------------|------------|---------------------------------|
| **0. Decisions & Docs** | `T0.1`–`T0.2` | Confirm SQLite driver, tag edit/delete permission rule, and cookie auth; update `Docs/api-plan.md` & `Docs/blogcraft-erd/` notes for added fields/endpoints; optionally sketch My Posts & Auth wireframes. | — | All ambiguities in Section 12 resolved. |
| **1. Backend Foundation** | `T1.1`–`T1.3` | Install backend deps (SQLite driver, `bcryptjs`, `jsonwebtoken`, `cookie-parser`, `zod`, `helmet`, `express-rate-limit`); update `.env.example` & create local `.env`; split `app.js` / `index.js` + `config/env.js` + `middleware/errorHandler.js` + `utils/errors.js`. | `T0` | `GET /api/health` works via `app.js`; JSON 404/error format verified. |
| **2. Database Layer** | `T2.1`–`T2.4` | Write `schema.sql` (`users`, `posts`, `tags`, `post_tags` + constraints & indexes), `database.js` (FKs + WAL), `init.js`, and idempotent `seed.js`. | `T1` | Running init + seed creates `server/data/blogcraft.db` cleanly with sample data. |
| **3. Auth API** | `T3.1`–`T3.4` | Implement password/JWT utils, `requireAuth` & `optionalAuth` middleware, and `/api/auth/register`, `/login`, `/logout`, `/me` with validation & rate limiting. | `T2` | Auth flow works with `HttpOnly` cookies; `/me` returns current user. |
| **4. Tags API** | `T4.1`–`T4.2` | Implement `GET /api/tags`, `POST /api/tags`, `PUT /api/tags/:id`, `DELETE /api/tags/:id` with case-insensitive duplicate prevention (`409`). | `T3` | Duplicate tags blocked at both service and DB levels. |
| **5. Posts API** | `T5.1`–`T5.4` | Implement `GET /api/posts` (`?q=&tag=`), `GET /api/posts/mine`, `GET /api/posts/:id` (draft-aware), `POST /api/posts`, `PUT /api/posts/:id`, `DELETE /api/posts/:id`, `PATCH /api/posts/:id/publish` with transactional `post_tags` sync. | `T3`, `T4` | Full CRUD, draft privacy, and owner-only checks working. |
| **6. Backend Testing** | `T6.1`–`T6.2` | Write `server/tests/api.test.js` covering every row in Section 9.1; update `server/package.json` `test` script to `node --test`. | `T4`, `T5` | All automated backend tests pass cleanly. |
| **7. Frontend Foundation** | `F1.1`–`F1.3` | Install `react-router-dom` (and optional `react-markdown`); set `<title>` in `index.html`; create wireframe-aligned design tokens in `index.css`; build shared `Navbar`, `Footer`, `NotFoundPage`, route shell. | `T0` | App routes smoothly across stub pages with consistent layout. |
| **8. API Client & Auth State** | `F2.1`–`F2.2` | Create `src/api/client.js`, `auth.js`, `posts.js`, `tags.js`; implement `AuthContext.jsx` and `ProtectedRoute.jsx`. | `F1`, `T3` | Session persists on reload; unauthenticated routes redirect to `/login`. |
| **9. Auth Page** | `F3.1` | Build `AuthPage` (Login & Register tabs, client validation, server error display, redirect back to target page). | `F2` | Register, login, logout work end-to-end in browser. |
| **10. Reader Pages** | `F4.1`–`F4.2` | Build `HomePage` (`SearchBar`, `TagFilterBar`, `PostCard` grid, URL query sync) and `PostDetailPage` (full article, image, author, date, tags, back link, owner draft banner). | `F2`, `T5` | Published posts browseable, searchable, and filterable by tag. |
| **11. Author Pages** | `F5.1`–`F5.2` | Build `EditorPage` (create + edit modes, `MarkdownToolbar`, `Preview`, `TagSelector` + inline create tag, image URL preview, `Save Draft` & `Publish`) and `MyPostsPage` (`All`/`Published`/`Drafts` tabs, `View`/`Edit`/`Publish`/`Delete` + `ConfirmModal`). | `F3`, `T4`, `T5` | Complete author workflow from drafting to publishing to deleting works. |
| **12. End-to-End QA & Polish** | `Q1.1`–`Q1.3` | Run full manual checklist (Section 9.3), run `client` `npm run lint` and `npm run build`, fix edge cases/responsive layout, verify no secrets committed, document run instructions (root `README.md`) & walkthrough. | `T6`, `F4`, `F5` | All tests, lint, build, and manual flows pass. |

> **Parallelization note:** Once `T3` (Auth) is done, `T4` (Tags) and `F1`–`F3` (Frontend foundation + Auth UI) can progress in parallel if desired.

---

## 11. Suggested Development Scripts & Env Variables

When implementation starts, update `.env.example` (and keep `.env` gitignored):

```env
PORT=5000
DB_PATH=./data/blogcraft.db
JWT_SECRET=replace-with-a-long-random-secret
JWT_EXPIRES_IN=7d
CLIENT_ORIGIN=http://localhost:5173
NODE_ENV=development
```

Optional convenience at root (not required for MVP): add a README explaining how to run `server` and `client` in two terminals (`cd server && npm run dev`, `cd client && npm run dev`).

---

## 12. Key Decisions to Confirm Before Starting Code

1. **SQLite driver:** Confirm `better-sqlite3` vs Node 24 built-in `node:sqlite`.
2. **Tag edit/delete permission (`api-plan.md` says *"Authorized users"*):**
   - Option A (simpler MVP): Any logged-in user can create tags; only the tag creator (`created_by`) or an `admin` can rename/delete a tag.
   - Option B (strict): Only `admin` users can rename/delete tags; any logged-in user can create/attach them.
   - Option C (open): Any logged-in user can edit/delete any tag.
3. **Featured image approach for MVP:** Image URL input (recommended for MVP, zero extra infra) vs local file upload via `multer` (recommended as Stretch).
4. **Post detail unauthorized draft status code:** Return `404` (hides existence of private drafts) vs `403 Forbidden`.
5. **Editor format:** Markdown textarea + formatting toolbar buttons + preview (recommended MVP) vs rich-text WYSIWYG (`contenteditable` / TipTap).
6. **Docs folder casing:** Repo disk folder is `Docs/` while git history tracks `docs/`. Confirm whether to standardize on lowercase `docs/`.
