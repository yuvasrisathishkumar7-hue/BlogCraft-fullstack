import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { deletePost, fetchMyPosts, publishPost } from "../api/posts";
import ConfirmDeleteModal from "../Components/ConfirmDeleteModal";

function formatDate(isoValue) {
  if (!isoValue) return "—";
  const date = new Date(isoValue);
  if (Number.isNaN(date.getTime())) return isoValue;
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatErrorMessage(err, fallback) {
  if (Array.isArray(err?.details) && err.details.length > 0) {
    return err.details.map((item) => item.message).join(" ");
  }
  return err?.message || fallback;
}

function MyPostsPage() {
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [postToDelete, setPostToDelete] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [publishingId, setPublishingId] = useState(null);
  const actionRef = useRef(false);

  useEffect(() => {
    let active = true;

    fetchMyPosts()
      .then((items) => {
        if (active) {
          setPosts(items);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err.message || "Unable to load your posts.");
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const isBusy = deletingId !== null || publishingId !== null;

  function openDeleteModal(post) {
    if (actionRef.current) return;
    setError("");
    setSuccess("");
    setPostToDelete(post);
  }

  function closeDeleteModal() {
    if (actionRef.current) return;
    setPostToDelete(null);
  }

  async function handlePublish(post) {
    if (actionRef.current || post.status === "published") return;

    actionRef.current = true;
    setPublishingId(post.id);
    setError("");
    setSuccess("");

    try {
      const response = await publishPost(post.id);
      const updatedPost = response.data?.post;
      if (updatedPost) {
        setPosts((prev) =>
          prev.map((item) => (item.id === post.id ? updatedPost : item))
        );
      }
      setSuccess(response.message || "Post published successfully.");
    } catch (err) {
      setError(formatErrorMessage(err, "Failed to publish post. Please try again."));
    } finally {
      actionRef.current = false;
      setPublishingId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!postToDelete || actionRef.current) return;

    const targetId = postToDelete.id;
    actionRef.current = true;
    setDeletingId(targetId);
    setError("");
    setSuccess("");

    try {
      const response = await deletePost(targetId);
      setPosts((prev) => prev.filter((item) => item.id !== targetId));
      setSuccess(response.message || "Post deleted successfully.");
      setPostToDelete(null);
    } catch (err) {
      setError(formatErrorMessage(err, "Failed to delete post. Please try again."));
      setPostToDelete(null);
    } finally {
      actionRef.current = false;
      setDeletingId(null);
    }
  }

  return (
    <main className="bc-posts-page">
      <div className="bc-posts-header">
        <div>
          <h1>My Posts</h1>
          <p className="bc-muted">Manage your published articles and drafts.</p>
        </div>
        <Link to="/write" className="bc-btn-primary">
          Write New Post
        </Link>
      </div>

      {error && (
        <div className="bc-alert-error" role="alert">
          {error}
        </div>
      )}

      {success && (
        <div className="bc-alert-success" role="status">
          {success}
        </div>
      )}

      {loading ? (
        <p className="bc-muted">Loading your posts...</p>
      ) : posts.length === 0 ? (
        <div className="bc-empty-state">
          <p>You haven&apos;t created any posts yet.</p>
        </div>
      ) : (
        <ul className="bc-posts-list">
          {posts.map((post) => {
            const isDeletingThis = deletingId === post.id;
            const isPublishingThis = publishingId === post.id;
            return (
              <li key={post.id} className="bc-post-row">
                <div className="bc-post-info">
                  <div className="bc-post-title-row">
                    <h2>{post.title}</h2>
                    <span className={`bc-status-badge ${post.status}`}>
                      {post.status}
                    </span>
                  </div>
                  <p className="bc-post-meta">
                    Updated {formatDate(post.updated_at)}
                    {post.published_at
                      ? ` · Published ${formatDate(post.published_at)}`
                      : ""}
                  </p>
                  {Array.isArray(post.tags) && post.tags.length > 0 && (
                    <div className="bc-tag-list">
                      {post.tags.map((tag) => (
                        <span key={tag.id} className="bc-tag-chip">
                          {tag.name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="bc-post-actions">
                  <Link
                    to={`/posts/${encodeURIComponent(post.id)}`}
                    className="bc-btn-secondary"
                  >
                    View
                  </Link>
                  <Link
                    to={`/editor/${encodeURIComponent(post.id)}`}
                    className="bc-btn-secondary"
                  >
                    Edit
                  </Link>
                  {post.status === "draft" && (
                    <button
                      type="button"
                      className="bc-btn-publish"
                      onClick={() => handlePublish(post)}
                      disabled={isBusy}
                    >
                      {isPublishingThis ? "Publishing..." : "Publish"}
                    </button>
                  )}
                  <button
                    type="button"
                    className="bc-btn-danger"
                    onClick={() => openDeleteModal(post)}
                    disabled={isBusy}
                  >
                    {isDeletingThis ? "Deleting..." : "Delete"}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDeleteModal
        post={postToDelete}
        isDeleting={Boolean(deletingId)}
        onCancel={closeDeleteModal}
        onConfirm={handleConfirmDelete}
      />
    </main>
  );
}

export default MyPostsPage;
