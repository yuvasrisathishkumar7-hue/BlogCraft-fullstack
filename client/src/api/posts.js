import { apiRequest } from "./client";

export async function fetchPublishedPosts({ q = "", tag = "" } = {}) {
  const params = new URLSearchParams();
  if (q.trim()) params.set("q", q.trim());
  if (tag.trim()) params.set("tag", tag.trim());
  const queryString = params.toString();
  const path = queryString ? `/api/posts?${queryString}` : "/api/posts";
  const payload = await apiRequest(path);
  return payload.data.posts;
}

export async function fetchPublicTags() {
  const payload = await apiRequest("/api/tags");
  // Ensure draft-only tags (post_count === 0) are never shown as public Home filters
  return payload.data.tags.filter((tag) => tag.post_count > 0);
}

export async function fetchAvailableTags() {
  const payload = await apiRequest("/api/tags");
  return payload.data.tags;
}

export async function fetchPostById(postId) {
  const payload = await apiRequest(`/api/posts/${encodeURIComponent(postId)}`);
  return payload.data.post;
}

export async function fetchMyPosts() {
  const payload = await apiRequest("/api/posts/mine");
  return payload.data.posts;
}

export async function createPost(postData) {
  return apiRequest("/api/posts", {
    method: "POST",
    body: postData,
    requireCsrf: true,
  });
}

export async function updatePost(postId, postData) {
  return apiRequest(`/api/posts/${encodeURIComponent(postId)}`, {
    method: "PUT",
    body: postData,
    requireCsrf: true,
  });
}

export async function publishPost(postId) {
  return apiRequest(`/api/posts/${encodeURIComponent(postId)}/publish`, {
    method: "PATCH",
    requireCsrf: true,
  });
}

export async function deletePost(postId) {
  return apiRequest(`/api/posts/${encodeURIComponent(postId)}`, {
    method: "DELETE",
    requireCsrf: true,
  });
}
