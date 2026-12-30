import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { fetchPostById } from "../api/posts";

function formatDate(isoValue) {
  if (!isoValue) return "";
  const date = new Date(isoValue);
  if (Number.isNaN(date.getTime())) return isoValue;
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function PostDetailPage() {
  const { id } = useParams();
  const [post, setPost] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    fetchPostById(id)
      .then((item) => {
        if (active) {
          setPost(item);
          setError("");
        }
      })
      .catch((err) => {
        if (active) {
          setPost(null);
          setError(
            err.status === 404
              ? "Post not found."
              : err.message || "Unable to load this post."
          );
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
  }, [id]);

  if (loading) {
    return (
      <main className="bc-detail-page">
        <p className="bc-muted">Loading post...</p>
      </main>
    );
  }

  if (error || !post) {
    return (
      <main className="bc-detail-page">
        <Link to="/" className="bc-back-link">
          ← Back to Home
        </Link>
        <div className="bc-empty-state">
          <h1>{error || "Post not found."}</h1>
        </div>
      </main>
    );
  }

  return (
    <main className="bc-detail-page">
      <Link to="/" className="bc-back-link">
        ← Back to Home
      </Link>

      <article className="bc-detail-article">
        <header className="bc-detail-header">
          {post.status === "draft" && (
            <span className="bc-status-badge draft">Draft Preview</span>
          )}
          <h1>{post.title}</h1>
          <p className="bc-post-meta">
            By {post.author?.name || "Unknown"}
            {post.published_at
              ? ` · Published ${formatDate(post.published_at)}`
              : ` · Updated ${formatDate(post.updated_at)}`}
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
        </header>

        {post.featured_image && (
          <img
            src={post.featured_image}
            alt={post.title}
            className="bc-detail-image"
          />
        )}

        <div className="bc-detail-content">{post.content}</div>
      </article>
    </main>
  );
}

export default PostDetailPage;
