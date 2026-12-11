/**
 * Manager lounge — local Facebook-style posts + reactions.
 * Shared only within this browser store (same limitation as auth).
 */
(function (global) {
  const KEY = 'flotomations_manager_feed_v1';

  function load() {
    try { return JSON.parse(localStorage.getItem(KEY) || '{"posts":[]}') || { posts: [] }; }
    catch { return { posts: [] }; }
  }
  function save(data) { localStorage.setItem(KEY, JSON.stringify(data)); }

  function uid() {
    return 'p_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }

  async function listPosts() {
    const data = load();
    return (data.posts || []).slice().sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }

  async function createPost({ authorEmail, authorName, authorPhoto, text, imageDataUrl, teamId }) {
    const data = load();
    const post = {
      id: uid(),
      authorEmail: String(authorEmail || '').toLowerCase(),
      authorName: authorName || authorEmail,
      authorPhoto: authorPhoto || '',
      teamId: teamId || '',
      text: String(text || '').trim(),
      imageDataUrl: imageDataUrl || '',
      createdAt: new Date().toISOString(),
      reactions: {}, // emoji -> [emails]
      comments: [],
    };
    if (!post.text && !post.imageDataUrl) return { ok: false, error: 'Write something or add a photo.' };
    data.posts.unshift(post);
    data.posts = data.posts.slice(0, 200);
    save(data);
    return { ok: true, post };
  }

  async function toggleReaction(postId, email, emoji) {
    const data = load();
    const post = (data.posts || []).find((p) => p.id === postId);
    if (!post) return { ok: false, error: 'Post not found' };
    if (!post.reactions) post.reactions = {};
    const key = emoji || '👍';
    const arr = new Set(post.reactions[key] || []);
    const em = String(email || '').toLowerCase();
    if (arr.has(em)) arr.delete(em); else arr.add(em);
    post.reactions[key] = Array.from(arr);
    save(data);
    return { ok: true, post };
  }

  async function addComment(postId, { email, name, text }) {
    const data = load();
    const post = (data.posts || []).find((p) => p.id === postId);
    if (!post) return { ok: false, error: 'Post not found' };
    const t = String(text || '').trim();
    if (!t) return { ok: false, error: 'Empty comment' };
    post.comments = post.comments || [];
    post.comments.push({
      id: uid(),
      email: String(email || '').toLowerCase(),
      name: name || email,
      text: t,
      createdAt: new Date().toISOString(),
    });
    save(data);
    return { ok: true, post };
  }

  async function deletePost(postId, email, isAdmin) {
    const data = load();
    const post = (data.posts || []).find((p) => p.id === postId);
    if (!post) return { ok: false, error: 'Post not found' };
    if (!isAdmin && post.authorEmail !== String(email || '').toLowerCase()) {
      return { ok: false, error: 'Only author/admin can delete' };
    }
    data.posts = data.posts.filter((p) => p.id !== postId);
    save(data);
    return { ok: true };
  }

  global.FlotoSocial = { listPosts, createPost, toggleReaction, addComment, deletePost };
})(window);
