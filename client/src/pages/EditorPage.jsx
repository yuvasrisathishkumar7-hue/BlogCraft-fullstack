import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  createPost,
  fetchAvailableTags,
  fetchPostById,
  publishPost,
  updatePost,
} from "../api/posts";
import { useAuth } from "../context/useAuth";

const TITLE_MIN_PUBLISH = 3;
const TITLE_MAX = 150;
const CONTENT_MIN_PUBLISH = 50;
const EXCERPT_MAX = 300;
const MAX_TAGS = 10;

function isValidHttpUrl(value) {
  if (!value) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function formatErrorMessage(err, fallback) {
  if (Array.isArray(err?.details) && err.details.length > 0) {
    return err.details.map((item) => item.message).join(" ");
  }
  return err?.message || fallback;
}

function validateEditorFields(form, forPublish) {
  const errors = {};
  const trimmedTitle = form.title.trim();
  const trimmedContent = form.content.trim();
  const trimmedExcerpt = form.excerpt.trim();
  const trimmedImage = form.featuredImage.trim();

  if (!trimmedTitle) {
    errors.title = "Title is required.";
  } else if (trimmedTitle.length > TITLE_MAX) {
    errors.title = `Title must be at most ${TITLE_MAX} characters.`;
  } else if (forPublish && trimmedTitle.length < TITLE_MIN_PUBLISH) {
    errors.title = `Title must be at least ${TITLE_MIN_PUBLISH} characters to publish.`;
  }

  if (forPublish && trimmedContent.length < CONTENT_MIN_PUBLISH) {
    errors.content = `Content must be at least ${CONTENT_MIN_PUBLISH} characters to publish.`;
  }

  if (trimmedExcerpt.length > EXCERPT_MAX) {
    errors.excerpt = `Excerpt must be at most ${EXCERPT_MAX} characters.`;
  }

  if (trimmedImage && !isValidHttpUrl(trimmedImage)) {
    errors.featuredImage = "Featured image must be a valid http:// or https:// URL.";
  }

  if (form.tagIds.length > MAX_TAGS) {
    errors.tagIds = `A post can have at most ${MAX_TAGS} tags.`;
  }

  return errors;
}

function buildPostPayload(form) {
  const trimmedExcerpt = form.excerpt.trim();
  const trimmedImage = form.featuredImage.trim();

  return {
    title: form.title.trim(),
    content: form.content,
    excerpt: trimmedExcerpt || null,
    featured_image: trimmedImage || null,
    tagIds: [...new Set(form.tagIds)],
  };
}

function mergeTags(existingList, incomingList) {
  const byId = new Map();
  for (const tag of existingList) {
    byId.set(tag.id, tag);
  }
  for (const tag of incomingList) {
    byId.set(tag.id, tag);
  }
  return [...byId.values()].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: "base" })
  );
}

function EditorForm({ postId }) {
  const isEditMode = Boolean(postId);
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const initialBanner = location.state?.banner || null;

  const [form, setForm] = useState({
    title: "",
    excerpt: "",
    featuredImage: "",
    content: "",
    tagIds: [],
  });
  const [postStatus, setPostStatus] = useState("draft");
  const [availableTags, setAvailableTags] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [forbidden, setForbidden] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [bannerError, setBannerError] = useState(
    initialBanner?.type === "error" ? initialBanner.message : ""
  );
  const [bannerSuccess, setBannerSuccess] = useState(
    initialBanner?.type === "success" ? initialBanner.message : ""
  );
  const [submittingAction, setSubmittingAction] = useState(null);
  const submittingRef = useRef(false);

  useEffect(() => {
    let active = true;

    async function loadEditorData() {
      try {
        const [tags, post] = await Promise.all([
          fetchAvailableTags(),
          isEditMode ? fetchPostById(postId) : Promise.resolve(null),
        ]);

        if (!active) return;

        if (isEditMode && post) {
          // UI-only ownership guard; backend enforces true author-only security.
          if (post.author?.id !== user?.id) {
            setForbidden(true);
            setAvailableTags(tags);
            return;
          }

          const postTags = Array.isArray(post.tags) ? post.tags : [];
          setForm({
            title: post.title || "",
            excerpt: post.excerpt || "",
            featuredImage: post.featured_image || "",
            content: post.content || "",
            tagIds: postTags.map((tag) => tag.id),
          });
          setPostStatus(post.status || "draft");
          setAvailableTags(mergeTags(tags, postTags));
        } else {
          setAvailableTags(tags);
        }
      } catch (err) {
        if (!active) return;
        setLoadError(
          err.status === 404
            ? "Post not found."
            : err.message || "Unable to load editor data."
        );
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    loadEditorData();

    return () => {
      active = false;
    };
  }, [isEditMode, postId, user?.id]);

  function clearFeedback() {
    setBannerError("");
    setBannerSuccess("");
  }

  function handleFieldChange(event) {
    const { name, value } = event.target;
    setForm((prev) => ({ ...prev, [name]: value }));
    setFieldErrors((prev) => ({ ...prev, [name]: "" }));
    clearFeedback();
  }

  function handleAddTag(tagId) {
    if (submittingRef.current) return;
    setForm((prev) => {
      if (prev.tagIds.includes(tagId) || prev.tagIds.length >= MAX_TAGS) {
        return prev;
      }
      return { ...prev, tagIds: [...prev.tagIds, tagId] };
    });
    setFieldErrors((prev) => ({ ...prev, tagIds: "" }));
    clearFeedback();
  }

  function handleRemoveTag(tagId) {
    if (submittingRef.current) return;
    setForm((prev) => ({
      ...prev,
      tagIds: prev.tagIds.filter((id) => id !== tagId),
    }));
    setFieldErrors((prev) => ({ ...prev, tagIds: "" }));
    clearFeedback();
  }

  function applyServerFieldErrors(err) {
    if (Array.isArray(err?.details)) {
      const next = {};
      for (const detail of err.details) {
        if (detail.field === "featured_image") {
          next.featuredImage = detail.message;
        } else if (detail.field) {
          next[detail.field] = detail.message;
        }
      }
      setFieldErrors(next);
    }
  }

  async function refreshTagsSafe(keepTags = []) {
    try {
      const latestTags = await fetchAvailableTags();
      setAvailableTags(mergeTags(latestTags, keepTags));
    } catch {
      // Keep current picker state if background tag refresh fails.
    }
  }

  async function handleSave() {
    if (submittingRef.current) return;
    clearFeedback();

    const errors = validateEditorFields(form, false);
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    submittingRef.current = true;
    setSubmittingAction("save");

    try {
      const payload = buildPostPayload(form);
      if (isEditMode) {
        const res = await updatePost(postId, payload);
        const updated = res.data?.post;
        if (updated) {
          const updatedTags = Array.isArray(updated.tags) ? updated.tags : [];
          setPostStatus(updated.status || postStatus);
          setForm({
            title: updated.title || "",
            excerpt: updated.excerpt || "",
            featuredImage: updated.featured_image || "",
            content: updated.content || "",
            tagIds: updatedTags.map((tag) => tag.id),
          });
          await refreshTagsSafe(updatedTags);
        }
        setBannerSuccess(
          postStatus === "published"
            ? "Changes saved."
            : res.message || "Draft saved successfully."
        );
      } else {
        const res = await createPost(payload);
        const created = res.data?.post;
        navigate(`/editor/${encodeURIComponent(created.id)}`, {
          replace: true,
          state: {
            banner: {
              type: "success",
              message: res.message || "Draft saved successfully.",
            },
          },
        });
      }
    } catch (err) {
      applyServerFieldErrors(err);
      setBannerError(formatErrorMessage(err, "Failed to save post. Please try again."));
    } finally {
      submittingRef.current = false;
      setSubmittingAction(null);
    }
  }

  async function handlePublish() {
    if (submittingRef.current || postStatus === "published") return;
    clearFeedback();

    const errors = validateEditorFields(form, true);
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    submittingRef.current = true;
    setSubmittingAction("publish");

    const payload = buildPostPayload(form);
    let savedPost = null;

    try {
      if (isEditMode) {
        const saveRes = await updatePost(postId, payload);
        savedPost = saveRes.data?.post;
      } else {
        const createRes = await createPost(payload);
        savedPost = createRes.data?.post;
      }
    } catch (err) {
      applyServerFieldErrors(err);
      setBannerError(
        formatErrorMessage(err, "Failed to save draft before publishing.")
      );
      submittingRef.current = false;
      setSubmittingAction(null);
      return;
    }

    try {
      const pubRes = await publishPost(savedPost.id);
      const published = pubRes.data?.post || savedPost;
      navigate(`/posts/${encodeURIComponent(published.id)}`, { replace: true });
    } catch (err) {
      const publishMessage = formatErrorMessage(
        err,
        "Publishing failed. Please try again."
      );
      if (!isEditMode) {
        // Preserve the newly saved draft so retrying never creates duplicate drafts.
        navigate(`/editor/${encodeURIComponent(savedPost.id)}`, {
          replace: true,
          state: {
            banner: {
              type: "error",
              message: `Draft saved, but publishing failed: ${publishMessage}`,
            },
          },
        });
      } else {
        const savedTags = Array.isArray(savedPost?.tags) ? savedPost.tags : [];
        setPostStatus(savedPost?.status || "draft");
        await refreshTagsSafe(savedTags);
        applyServerFieldErrors(err);
        setBannerError(`Changes saved as draft, but publishing failed: ${publishMessage}`);
      }
    } finally {
      submittingRef.current = false;
      setSubmittingAction(null);
    }
  }

  if (loading) {
    return (
      <main className="bc-editor-page">
        <p className="bc-muted">Loading editor...</p>
      </main>
    );
  }

  if (loadError) {
    return (
      <main className="bc-editor-page">
        <Link to="/my-posts" className="bc-back-link">
          ← Back to My Posts
        </Link>
        <div className="bc-empty-state">
          <h1>{loadError}</h1>
        </div>
      </main>
    );
  }

  if (forbidden) {
    return (
      <main className="bc-editor-page">
        <Link to="/my-posts" className="bc-back-link">
          ← Back to My Posts
        </Link>
        <div className="bc-empty-state">
          <h1>You do not have permission to edit this post.</h1>
          <p className="bc-muted">Only the author of a post can edit it.</p>
        </div>
      </main>
    );
  }

  const isBusy = submittingAction !== null;
  const tagMap = new Map(availableTags.map((tag) => [tag.id, tag]));
  const selectedTags = form.tagIds.map((id) => tagMap.get(id)).filter(Boolean);
  const unselectedTags = availableTags.filter(
    (tag) => !form.tagIds.includes(tag.id)
  );
  const previewImageUrl =
    form.featuredImage.trim() && isValidHttpUrl(form.featuredImage.trim())
      ? form.featuredImage.trim()
      : "";

  return (
    <main className="bc-editor-page">
      <div className="bc-editor-header">
        <div>
          <Link to="/my-posts" className="bc-back-link">
            ← Back to My Posts
          </Link>
          <div className="bc-post-title-row">
            <h1>{isEditMode ? "Edit Post" : "Write a Blog Post"}</h1>
            <span className={`bc-status-badge ${postStatus}`}>
              {postStatus}
            </span>
          </div>
        </div>
        {isEditMode && (
          <Link
            to={`/posts/${encodeURIComponent(postId)}`}
            className="bc-btn-secondary"
          >
            View Post
          </Link>
        )}
      </div>

      {bannerError && (
        <div className="bc-alert-error" role="alert">
          {bannerError}
        </div>
      )}

      {bannerSuccess && (
        <div className="bc-alert-success" role="status">
          {bannerSuccess}
        </div>
      )}

      <form
        className="bc-editor-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          handleSave();
        }}
      >
        <label className="bc-field">
          <div className="bc-field-label-row">
            <span>Title</span>
            <small className="bc-char-counter">
              {form.title.trim().length} / {TITLE_MAX}
              {postStatus === "draft" ? " (min 3 to publish)" : ""}
            </small>
          </div>
          <input
            type="text"
            name="title"
            value={form.title}
            onChange={handleFieldChange}
            placeholder="Enter your blog title..."
            disabled={isBusy}
          />
          {fieldErrors.title && (
            <small className="bc-field-error">{fieldErrors.title}</small>
          )}
        </label>

        <label className="bc-field">
          <div className="bc-field-label-row">
            <span>Excerpt (optional)</span>
            <small className="bc-char-counter">
              {form.excerpt.trim().length} / {EXCERPT_MAX}
            </small>
          </div>
          <textarea
            name="excerpt"
            rows={2}
            value={form.excerpt}
            onChange={handleFieldChange}
            placeholder="Short summary shown on the home feed..."
            disabled={isBusy}
          />
          {fieldErrors.excerpt && (
            <small className="bc-field-error">{fieldErrors.excerpt}</small>
          )}
        </label>

        <label className="bc-field">
          <span>Featured Image URL (optional, http/https)</span>
          <input
            type="url"
            name="featuredImage"
            value={form.featuredImage}
            onChange={handleFieldChange}
            placeholder="https://example.com/cover.jpg"
            disabled={isBusy}
          />
          {fieldErrors.featuredImage && (
            <small className="bc-field-error">{fieldErrors.featuredImage}</small>
          )}
          {previewImageUrl && (
            <img
              src={previewImageUrl}
              alt="Featured preview"
              className="bc-editor-image-preview"
            />
          )}
        </label>

        <label className="bc-field">
          <div className="bc-field-label-row">
            <span>Content</span>
            <small className="bc-char-counter">
              {form.content.trim().length} chars
              {postStatus === "draft" ? " (min 50 to publish)" : ""}
            </small>
          </div>
          <textarea
            name="content"
            rows={12}
            value={form.content}
            onChange={handleFieldChange}
            placeholder="Write your blog content here..."
            disabled={isBusy}
          />
          {fieldErrors.content && (
            <small className="bc-field-error">{fieldErrors.content}</small>
          )}
        </label>

        <div className="bc-field">
          <div className="bc-field-label-row">
            <span>Tags (optional)</span>
            <small className="bc-char-counter">
              {form.tagIds.length} / {MAX_TAGS} tags selected
            </small>
          </div>

          <div className="bc-tag-picker">
            {selectedTags.length > 0 ? (
              <div className="bc-tag-list" aria-label="Selected tags">
                {selectedTags.map((tag) => (
                  <span key={tag.id} className="bc-tag-chip bc-tag-chip-removable">
                    <span>{tag.name}</span>
                    <button
                      type="button"
                      className="bc-tag-remove-btn"
                      aria-label={`Remove tag ${tag.name}`}
                      onClick={() => handleRemoveTag(tag.id)}
                      disabled={isBusy}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            ) : (
              <p className="bc-muted bc-tag-empty">No tags selected.</p>
            )}

            {unselectedTags.length > 0 ? (
              <div className="bc-tag-available">
                <small className="bc-muted">Add existing tags:</small>
                <div className="bc-tag-list">
                  {unselectedTags.map((tag) => (
                    <button
                      key={tag.id}
                      type="button"
                      className="bc-tag-add-btn"
                      onClick={() => handleAddTag(tag.id)}
                      disabled={isBusy || form.tagIds.length >= MAX_TAGS}
                    >
                      + {tag.name}
                    </button>
                  ))}
                </div>
              </div>
            ) : availableTags.length === 0 ? (
              <p className="bc-muted bc-tag-empty">
                No existing tags available yet.
              </p>
            ) : null}
          </div>

          {fieldErrors.tagIds && (
            <small className="bc-field-error">{fieldErrors.tagIds}</small>
          )}
        </div>

        <div className="bc-editor-actions">
          <Link to="/my-posts" className="bc-btn-secondary">
            Cancel
          </Link>

          <button
            type="submit"
            className={postStatus === "published" ? "bc-btn-primary" : "bc-btn-secondary"}
            disabled={isBusy}
          >
            {submittingAction === "save"
              ? "Saving..."
              : postStatus === "published"
                ? "Save Changes"
                : "Save Draft"}
          </button>

          {postStatus !== "published" && (
            <button
              type="button"
              className="bc-btn-publish"
              onClick={handlePublish}
              disabled={isBusy}
            >
              {submittingAction === "publish" ? "Publishing..." : "Publish"}
            </button>
          )}
        </div>
      </form>
    </main>
  );
}

function EditorPage() {
  const { id } = useParams();
  return <EditorForm key={id || "new"} postId={id || null} />;
}

export default EditorPage;
