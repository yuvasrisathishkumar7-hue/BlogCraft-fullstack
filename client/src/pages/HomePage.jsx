import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { fetchPublicTags, fetchPublishedPosts } from "../api/posts";

function formatDate(isoValue) {
  if (!isoValue) return "";
  const date = new Date(isoValue);
  if (Number.isNaN(date.getTime())) return isoValue;
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function HomePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const qParam = searchParams.get("q") || "";
  const tagParam = searchParams.get("tag") || "";

  const [searchInput, setSearchInput] = useState(qParam);
  const [posts, setPosts] = useState([]);
  const [tags, setTags] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    fetchPublicTags()
      .then((items) => {
        if (active) setTags(items);
      })
      .catch(() => {
        // Keep public feed usable even if tag filters fail to load.
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;

    fetchPublishedPosts({ q: qParam, tag: tagParam })
      .then((items) => {
        if (active) {
          setPosts(items);
          setError("");
        }
      })
      .catch((err) => {
        if (active) {
          setError(err.message || "Unable to load published posts.");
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
  }, [qParam, tagParam]);

  function handleSearchSubmit(event) {
    event.preventDefault();
    const next = new URLSearchParams(searchParams);
    const trimmed = searchInput.trim();
    if (trimmed) {
      next.set("q", trimmed);
    } else {
      next.delete("q");
    }
    setLoading(true);
    setSearchParams(next);
  }

  function handleTagClick(tagName) {
    const next = new URLSearchParams(searchParams);
    if (tagParam.toLowerCase() === tagName.toLowerCase()) {
      next.delete("tag");
    } else {
      next.set("tag", tagName);
    }
    setLoading(true);
    setSearchParams(next);
  }

  function clearFilters() {
    setSearchInput("");
    setLoading(true);
    setSearchParams({});
  }

  return (
    <main className="bc-feed-page">
      <header className="bc-feed-hero">
        <h1>Welcome to BlogCraft</h1>
        <p className="bc-muted">
          Explore published articles on technology, programming, and education.
        </p>

        <form onSubmit={handleSearchSubmit} className="bc-search-form" role="search">
          <input
            type="search"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search blog posts by keyword..."
            aria-label="Search blog posts"
          />
          <button type="submit" className="bc-btn-primary">
            Search
          </button>
          {(qParam || tagParam) && (
            <button
              type="button"
              className="bc-btn-secondary"
              onClick={clearFilters}
            >
              Clear
            </button>
          )}
        </form>

        {tags.length > 0 && (
          <div className="bc-filter-chips" aria-label="Filter posts by tag">
            {tags.map((tag) => {
              const isActive = tagParam.toLowerCase() === tag.name.toLowerCase();
              return (
                <button
                  key={tag.id}
                  type="button"
                  className={`bc-tag-filter-btn ${isActive ? "active" : ""}`}
                  onClick={() => handleTagClick(tag.name)}
                >
                  {tag.name} ({tag.post_count})
                </button>
              );
            })}
          </div>
        )}
      </header>

      {error && (
        <div className="bc-alert-error" role="alert">
          {error}
        </div>
      )}

      {loading ? (
        <p className="bc-muted bc-center-text">Loading published posts...</p>
      ) : posts.length === 0 ? (
        <div className="bc-empty-state">
          <p>
            {qParam || tagParam
              ? "No published posts match your search."
              : "No published posts yet."}
          </p>
        </div>
      ) : (
        <section className="bc-card-grid" aria-label="Published blog posts">
          {posts.map((post) => (
            <article key={post.id} className="bc-post-card">
              {post.featured_image ? (
                <img
                  src={post.featured_image}
                  alt={post.title}
                  className="bc-card-image"
                />
              ) : (
                <div className="bc-card-image bc-card-image-placeholder">
                  BlogCraft
                </div>
              )}

              <div className="bc-card-body">
                <h2>{post.title}</h2>
                {post.excerpt && <p className="bc-card-excerpt">{post.excerpt}</p>}
                <p className="bc-post-meta">
                  By {post.author?.name || "Unknown"}
                  {post.published_at ? ` · ${formatDate(post.published_at)}` : ""}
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

                <Link to={`/posts/${encodeURIComponent(post.id)}`} className="bc-btn-primary bc-card-cta">
                  Read More
                </Link>
              </div>
            </article>
          ))}
        </section>
      )}

      <p className="bc-feed-note">
        Only published blog posts are displayed to visitors.
      </p>
    </main>
  );
}

export default HomePage;
