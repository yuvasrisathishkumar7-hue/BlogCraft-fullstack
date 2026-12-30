import { useEffect } from "react";

function ConfirmDeleteModal({ post, isDeleting, onCancel, onConfirm }) {
  useEffect(() => {
    if (!post) return undefined;

    function handleKeyDown(event) {
      if (event.key === "Escape" && !isDeleting) {
        onCancel();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [post, isDeleting, onCancel]);

  if (!post) return null;

  return (
    <div
      className="bc-modal-backdrop"
      role="presentation"
      onClick={() => {
        if (!isDeleting) onCancel();
      }}
    >
      <div
        className="bc-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-post-modal-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="delete-post-modal-title">Delete Post</h2>
        <p>
          Are you sure you want to permanently delete{" "}
          <strong>{post.title}</strong>?
        </p>
        <p className="bc-modal-warning">
          This action cannot be undone. Unused tags linked only to this post
          will also be removed.
        </p>

        <div className="bc-modal-actions">
          <button
            type="button"
            className="bc-btn-secondary"
            onClick={onCancel}
            disabled={isDeleting}
          >
            Cancel
          </button>
          <button
            type="button"
            className="bc-btn-danger"
            onClick={onConfirm}
            disabled={isDeleting}
          >
            {isDeleting ? "Deleting..." : "Delete Post"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default ConfirmDeleteModal;
