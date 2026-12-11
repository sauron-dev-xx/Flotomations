/**
 * Manager lounge — posts, polls, reactions.
 */
(function (global) {
  const KEY = 'flotomations_manager_feed_v1';
  const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '😡', '🤮', '🤢', '🤯', '💩', '👎', '🔥'];

  function load() {
    try {
      return JSON.parse(localStorage.getItem(KEY) || '{"posts":[]}');
    } catch {
      return { posts: [] };
    }
  }
  function save(data) {
    localStorage.setItem(KEY, JSON.stringify(data));
  }
  function uid() {
    return 'p_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }

  async function listPosts() {
    const data = load();
    return (data.posts || [])
      .slice()
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  }

  async function createPost({
    authorEmail,
    authorName,
    authorPhoto,
    text,
    imageDataUrl,
    teamId,
    poll,
  }) {
    const data = load();
    const options = (poll && poll.options ? poll.options : [])
      .map((o) => String(o || '').trim())
      .filter(Boolean)
      .slice(0, 6);
    const post = {
      id: uid(),
      authorEmail: String(authorEmail || '').toLowerCase(),
      authorName: authorName || authorEmail,
      authorPhoto: authorPhoto || '',
      teamId: teamId || '',
      text: String(text || '').trim(),
      imageDataUrl: imageDataUrl || '',
      createdAt: new Date().toISOString(),
      reactions: {},
      comments: [],
      poll:
        options.length >= 2
          ? {
              question: String((poll && poll.question) || text || 'Poll').trim(),
              options: options.map((label) => ({ label, votes: [] })),
            }
          : null,
    };
    if (!post.text && !post.imageDataUrl && !post.poll) {
      return { ok: false, error: 'Write something, add a photo, or create a poll (2+ options).' };
    }
    data.posts = data.posts || [];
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
    const key = REACTIONS.includes(emoji) ? emoji : emoji || '👍';
    const em = String(email || '').toLowerCase();
    // one reaction type toggle; allow multiple types
    const arr = new Set(post.reactions[key] || []);
    if (arr.has(em)) arr.delete(em);
    else arr.add(em);
    post.reactions[key] = Array.from(arr);
    save(data);
    return { ok: true, post };
  }

  async function votePoll(postId, email, optionIndex) {
    const data = load();
    const post = (data.posts || []).find((p) => p.id === postId);
    if (!post || !post.poll || !post.poll.options) {
      return { ok: false, error: 'Poll not found' };
    }
    const idx = Number(optionIndex);
    if (idx < 0 || idx >= post.poll.options.length) {
      return { ok: false, error: 'Invalid option' };
    }
    const em = String(email || '').toLowerCase();
    // remove prior votes by this user
    post.poll.options.forEach((opt) => {
      opt.votes = (opt.votes || []).filter((v) => v !== em);
    });
    post.poll.options[idx].votes = post.poll.options[idx].votes || [];
    post.poll.options[idx].votes.push(em);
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
    data.posts = (data.posts || []).filter((p) => p.id !== postId);
    save(data);
    return { ok: true };
  }

  global.FlotoSocial = {
    REACTIONS,
    listPosts,
    createPost,
    toggleReaction,
    votePoll,
    addComment,
    deletePost,
  };
})(window);
