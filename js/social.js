/**
 * Lounge — posts shared via Apps Script when sheet bridge is set;
 * falls back to localStorage on this browser only.
 */
(function (global) {
  const KEY = 'flotomations_lounge_feed_v2';
  const LEGACY_KEY = 'flotomations_manager_feed_v1';

  const SUBJECTS = [
    { id: 'development', label: 'Development', tone: 'blue' },
    { id: 'requirement', label: 'Requirement', tone: 'violet' },
    { id: 'work', label: 'Work', tone: 'slate' },
    { id: 'fun', label: 'Fun', tone: 'amber' },
    { id: 'venting', label: 'Venting', tone: 'rose' },
    { id: 'people', label: 'People', tone: 'cyan' },
    { id: 'founder', label: 'Founder', tone: 'indigo' },
  ];

  const REACTIONS = [
    { id: 'love', label: 'Love' },
    { id: 'clap', label: 'Clap' },
    { id: 'fire', label: 'Fire' },
    { id: 'wow', label: 'Wow' },
    { id: 'sad', label: 'Sad' },
    { id: 'angry', label: 'Angry' },
    { id: 'hate', label: 'Hate' },
    { id: 'crazy', label: 'Crazy' },
    { id: 'puke', label: 'Puke' },
    { id: 'party', label: 'Party' },
  ];
  const REACTION_IDS = REACTIONS.map((r) => r.id);

  function gasUrl() {
    if (typeof global.__flotoGasUrl === 'function') return global.__flotoGasUrl() || '';
    return localStorage.getItem('floto_gas_url') || '';
  }

  async function gasPost(payload) {
    const url = gasUrl();
    if (!url) return { ok: false, localOnly: true, message: 'No sheet bridge' };
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
        redirect: 'follow',
      });
      const text = await res.text();
      try {
        return JSON.parse(text);
      } catch {
        return { ok: false, message: 'Non-JSON from sheet bridge' };
      }
    } catch (e) {
      return { ok: false, message: String(e.message || e) };
    }
  }

  function loadLocal() {
    try {
      let data = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (!data) {
        const legacy = JSON.parse(localStorage.getItem(LEGACY_KEY) || '{"posts":[]}');
        data = { posts: legacy.posts || [] };
        saveLocal(data);
      }
      return data;
    } catch {
      return { posts: [] };
    }
  }
  function saveLocal(data) {
    localStorage.setItem(KEY, JSON.stringify(data));
  }
  function uid() {
    return 'p_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }

  function normalizeReactions(reactions) {
    const out = {};
    const map = {
      '👍': 'clap', '❤️': 'love', '😂': 'crazy', '😮': 'wow', '😢': 'sad',
      '😡': 'angry', '🤮': 'puke', '🤢': 'puke', '🤯': 'crazy', '💩': 'hate',
      '👎': 'hate', '🔥': 'fire',
    };
    Object.entries(reactions || {}).forEach(([k, arr]) => {
      const id = map[k] || (REACTION_IDS.includes(k) ? k : null);
      if (!id) return;
      out[id] = Array.from(new Set([...(out[id] || []), ...(arr || [])]));
    });
    return out;
  }

  function normalizePost(p) {
    return {
      ...p,
      reactions: normalizeReactions(p.reactions),
      tags: p.tags || [],
      subject: p.subject || 'work',
    };
  }

  let _shared = null; // null unknown, true/false after first list

  async function listPosts() {
    const remote = await gasPost({ action: 'loungeList' });
    if (remote && remote.ok && Array.isArray(remote.posts)) {
      _shared = true;
      const posts = remote.posts.map(normalizePost)
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
      // mirror cache
      saveLocal({ posts });
      return { posts, shared: true };
    }
    _shared = false;
    const data = loadLocal();
    return {
      posts: (data.posts || []).map(normalizePost)
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))),
      shared: false,
    };
  }

  async function persistPost(post) {
    const remote = await gasPost({ action: 'loungeSave', post });
    if (remote && remote.ok) {
      _shared = true;
      return { ok: true, shared: true, post: remote.post || post };
    }
    // local fallback
    const data = loadLocal();
    data.posts = data.posts || [];
    const i = data.posts.findIndex((p) => p.id === post.id);
    if (i >= 0) data.posts[i] = post;
    else data.posts.unshift(post);
    data.posts = data.posts.slice(0, 300);
    saveLocal(data);
    return {
      ok: true,
      shared: false,
      post,
      warning: gasUrl()
        ? (remote.message || 'Could not reach sheet bridge — saved on this device only')
        : 'Sheet bridge not set — lounge is only on this browser until Admin links the Apps Script URL for everyone',
    };
  }

  async function createPost({
    authorEmail,
    authorName,
    authorPhoto,
    text,
    imageDataUrl,
    subject,
    tags,
    poll,
  }) {
    const options = (poll && poll.options ? poll.options : [])
      .map((o) => String(o || '').trim())
      .filter(Boolean)
      .slice(0, 6);
    const sub = SUBJECTS.find((s) => s.id === subject)?.id || 'work';
    const tagList = (tags || [])
      .map((t) => ({
        email: String(t.email || '').toLowerCase(),
        name: t.name || t.email || '',
      }))
      .filter((t) => t.email);

    const post = {
      id: uid(),
      authorEmail: String(authorEmail || '').toLowerCase(),
      authorName: authorName || authorEmail,
      authorPhoto: authorPhoto || '',
      subject: sub,
      tags: tagList,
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
    return persistPost(post);
  }

  async function toggleReaction(postId, email, reactionId) {
    const listed = await listPosts();
    const post = (listed.posts || []).find((p) => p.id === postId);
    if (!post) return { ok: false, error: 'Post not found' };
    post.reactions = normalizeReactions(post.reactions);
    const key = REACTION_IDS.includes(reactionId) ? reactionId : 'love';
    const em = String(email || '').toLowerCase();
    const arr = new Set(post.reactions[key] || []);
    if (arr.has(em)) arr.delete(em);
    else arr.add(em);
    post.reactions[key] = Array.from(arr);
    return persistPost(post);
  }

  async function votePoll(postId, email, optionIndex) {
    const listed = await listPosts();
    const post = (listed.posts || []).find((p) => p.id === postId);
    if (!post || !post.poll || !post.poll.options) return { ok: false, error: 'Poll not found' };
    const idx = Number(optionIndex);
    if (idx < 0 || idx >= post.poll.options.length) return { ok: false, error: 'Invalid option' };
    const em = String(email || '').toLowerCase();
    post.poll.options.forEach((opt) => {
      opt.votes = (opt.votes || []).filter((v) => v !== em);
    });
    post.poll.options[idx].votes = post.poll.options[idx].votes || [];
    post.poll.options[idx].votes.push(em);
    return persistPost(post);
  }

  async function addComment(postId, { email, name, text }) {
    const listed = await listPosts();
    const post = (listed.posts || []).find((p) => p.id === postId);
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
    return persistPost(post);
  }

  async function deletePost(postId, email, canModerate) {
    const listed = await listPosts();
    const post = (listed.posts || []).find((p) => p.id === postId);
    if (!post) return { ok: false, error: 'Post not found' };
    const em = String(email || '').toLowerCase();
    if (!canModerate && post.authorEmail !== em) {
      return { ok: false, error: 'You can only delete your own posts' };
    }
    const remote = await gasPost({ action: 'loungeDelete', id: postId });
    // always update local cache
    const data = loadLocal();
    data.posts = (data.posts || []).filter((p) => p.id !== postId);
    saveLocal(data);
    if (remote && remote.ok) return { ok: true, shared: true };
    if (!gasUrl()) return { ok: true, shared: false, warning: 'Deleted on this browser only' };
    return { ok: true, shared: false, warning: remote.message || 'Deleted locally; sheet bridge unreachable' };
  }

  function isShared() {
    return !!_shared && !!gasUrl();
  }

  function reactionSvg(id) {
    const common =
      'xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="26" height="26" aria-hidden="true"';
    const faces = {
      love: `<svg ${common}><circle cx="32" cy="32" r="30" fill="#FFB7C5"/><circle cx="22" cy="26" r="4" fill="#5B2C2C"/><circle cx="42" cy="26" r="4" fill="#5B2C2C"/><path d="M20 40c4 8 20 8 24 0" fill="none" stroke="#5B2C2C" stroke-width="3" stroke-linecap="round"/><path d="M14 18c3-6 9-4 10 1M40 19c2-6 8-5 10 1" fill="none" stroke="#FF4D6D" stroke-width="3" stroke-linecap="round"/><circle cx="48" cy="38" r="5" fill="#FF8FAB" opacity=".9"/></svg>`,
      clap: `<svg ${common}><circle cx="32" cy="32" r="30" fill="#FFE08A"/><circle cx="22" cy="26" r="4" fill="#4A3728"/><circle cx="42" cy="26" r="4" fill="#4A3728"/><path d="M22 40c3 6 17 6 20 0" fill="none" stroke="#4A3728" stroke-width="3" stroke-linecap="round"/><path d="M8 30l8 4M56 30l-8 4M10 42l8 2M54 42l-8 2" stroke="#F59E0B" stroke-width="3" stroke-linecap="round"/></svg>`,
      fire: `<svg ${common}><circle cx="32" cy="34" r="28" fill="#FFD6A5"/><path d="M32 8c8 10 4 14 4 20 0 2 2 4 4 4-6 10-20 10-20-2 0-8 6-12 12-22z" fill="#FF6B35"/><path d="M30 22c3 4 2 7 2 10 0 1 1 2 2 2-3 5-10 5-10-1 0-4 3-6 6-11z" fill="#FFD166"/><circle cx="24" cy="30" r="3" fill="#4A3728"/><circle cx="40" cy="30" r="3" fill="#4A3728"/><path d="M24 42c3 5 13 5 16 0" fill="none" stroke="#4A3728" stroke-width="2.5" stroke-linecap="round"/></svg>`,
      wow: `<svg ${common}><circle cx="32" cy="32" r="30" fill="#C7F0FF"/><circle cx="22" cy="24" r="5" fill="#1E3A5F"/><circle cx="42" cy="24" r="5" fill="#1E3A5F"/><circle cx="22" cy="24" r="2" fill="#fff"/><circle cx="42" cy="24" r="2" fill="#fff"/><ellipse cx="32" cy="44" rx="7" ry="9" fill="#1E3A5F"/></svg>`,
      sad: `<svg ${common}><circle cx="32" cy="32" r="30" fill="#B8C5FF"/><circle cx="22" cy="28" r="4" fill="#2C3E6B"/><circle cx="42" cy="28" r="4" fill="#2C3E6B"/><path d="M22 48c4-7 16-7 20 0" fill="none" stroke="#2C3E6B" stroke-width="3" stroke-linecap="round"/><path d="M18 22c2 4 6 4 8 0M38 22c2 4 6 4 8 0" fill="none" stroke="#7B8CDE" stroke-width="3" stroke-linecap="round"/></svg>`,
      angry: `<svg ${common}><circle cx="32" cy="32" r="30" fill="#FFADAD"/><path d="M14 20l14 6M50 20L36 26" stroke="#5B1A1A" stroke-width="3.5" stroke-linecap="round"/><circle cx="22" cy="30" r="4" fill="#5B1A1A"/><circle cx="42" cy="30" r="4" fill="#5B1A1A"/><path d="M24 46c5-4 11-4 16 0" fill="none" stroke="#5B1A1A" stroke-width="3" stroke-linecap="round"/></svg>`,
      hate: `<svg ${common}><circle cx="32" cy="32" r="30" fill="#D8B4FE"/><path d="M16 22l12 4M48 22L36 26" stroke="#3B0764" stroke-width="3" stroke-linecap="round"/><circle cx="22" cy="30" r="3.5" fill="#3B0764"/><circle cx="42" cy="30" r="3.5" fill="#3B0764"/><path d="M24 44h16" stroke="#3B0764" stroke-width="3" stroke-linecap="round"/></svg>`,
      crazy: `<svg ${common}><circle cx="32" cy="32" r="30" fill="#BBF7D0"/><circle cx="20" cy="26" r="6" fill="#fff" stroke="#14532D" stroke-width="2"/><circle cx="44" cy="26" r="6" fill="#fff" stroke="#14532D" stroke-width="2"/><circle cx="20" cy="26" r="2.5" fill="#14532D"/><circle cx="46" cy="26" r="2.5" fill="#14532D"/><path d="M22 42c2 8 18 8 22 0" fill="none" stroke="#14532D" stroke-width="3" stroke-linecap="round"/></svg>`,
      puke: `<svg ${common}><circle cx="32" cy="30" r="28" fill="#A7F3D0"/><circle cx="22" cy="24" r="4" fill="#064E3B"/><circle cx="42" cy="24" r="4" fill="#064E3B"/><path d="M20 36c4 2 8 8 12 8s8-6 12-8" fill="none" stroke="#064E3B" stroke-width="3" stroke-linecap="round"/><path d="M28 44c0 6 2 12 4 14 4-2 6-8 6-14" fill="#86EFAC"/></svg>`,
      party: `<svg ${common}><circle cx="32" cy="34" r="26" fill="#FDE68A"/><path d="M18 10h28l-4 12H22z" fill="#A78BFA"/><circle cx="32" cy="8" r="4" fill="#F472B6"/><circle cx="22" cy="30" r="3.5" fill="#78350F"/><circle cx="42" cy="30" r="3.5" fill="#78350F"/><path d="M24 42c3 6 13 6 16 0" fill="none" stroke="#78350F" stroke-width="3" stroke-linecap="round"/><circle cx="10" cy="22" r="3" fill="#34D399"/><circle cx="54" cy="20" r="3" fill="#60A5FA"/></svg>`,
    };
    return faces[id] || faces.love;
  }

  global.FlotoSocial = {
    SUBJECTS,
    REACTIONS,
    REACTION_IDS,
    reactionSvg,
    listPosts,
    createPost,
    toggleReaction,
    votePoll,
    addComment,
    deletePost,
    isShared,
    gasUrl,
  };
})(window);
