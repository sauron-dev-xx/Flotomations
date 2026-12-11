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
    { id: 'love', label: 'Love', emoji: '❤️' },
    { id: 'clap', label: 'Clap', emoji: '👏' },
    { id: 'fire', label: 'Fire', emoji: '🔥' },
    { id: 'wow', label: 'Wow', emoji: '😮' },
    { id: 'sad', label: 'Sad', emoji: '😢' },
    { id: 'laugh', label: 'Laugh', emoji: '😂' },
    { id: 'angry', label: 'Angry', emoji: '😡' },
    { id: 'think', label: 'Think', emoji: '🤔' },
    { id: 'party', label: 'Party', emoji: '🥳' },
    { id: 'thumbsup', label: 'Yes', emoji: '👍' },
  ];
  const REACTION_IDS = REACTIONS.map((r) => r.id);

  function gasUrl() {
    if (typeof global.__flotoGasUrl === 'function') return global.__flotoGasUrl() || '';
    return localStorage.getItem('floto_gas_url') || '';
  }


  function andurilBase() {
    if (typeof global.__flotoAndurilUrl === 'function') return global.__flotoAndurilUrl() || '';
    return localStorage.getItem('floto_anduril_url') || 'http://127.0.0.1:8000';
  }

  async function andurilLounge(path, body) {
    const base = andurilBase().replace(/\/$/, '');
    if (!base) return { ok: false, message: 'No Anduril URL' };
    try {
      const opts = {
        method: body ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json' },
      };
      if (body) opts.body = JSON.stringify(body);
      const res = await fetch(base + path, opts);
      return await res.json();
    } catch (e) {
      return { ok: false, message: String(e.message || e) };
    }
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
      '👍': 'thumbsup', '❤️': 'love', '😂': 'laugh', '😮': 'wow', '😢': 'sad',
      '😡': 'angry', '🤔': 'think', '🥳': 'party', '🔥': 'fire', '👏': 'clap',
      '🤮': 'puke', '🤢': 'puke', '🤯': 'crazy', '💩': 'hate', '👎': 'hate',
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


  function postFreshness(p) {
    const rx = p.reactions || {};
    let n = 0;
    Object.values(rx).forEach((arr) => { n += (arr || []).length; });
    n += (p.comments || []).length;
    if (p.poll && p.poll.options) {
      p.poll.options.forEach((o) => { n += (o.votes || []).length; });
    }
    return n;
  }

  function mergePosts(primary, secondary) {
    const map = new Map();
    [...(secondary || []), ...(primary || [])].forEach((raw) => {
      const p = normalizePost(raw);
      if (!p.id) return;
      const prev = map.get(p.id);
      if (!prev) {
        map.set(p.id, p);
        return;
      }
      // keep richer engagement; prefer newer createdAt on tie
      const a = postFreshness(p);
      const b = postFreshness(prev);
      if (a > b) map.set(p.id, p);
      else if (a === b && String(p.createdAt || '') > String(prev.createdAt || '')) map.set(p.id, p);
      else {
        // merge reactions/comments sets
        const merged = { ...prev, ...p };
        const rx = { ...(prev.reactions || {}) };
        Object.entries(p.reactions || {}).forEach(([k, arr]) => {
          rx[k] = Array.from(new Set([...(rx[k] || []), ...(arr || [])]));
        });
        const comments = [...(prev.comments || [])];
        const seen = new Set(comments.map((c) => c.id || (c.email + '|' + c.text + '|' + c.createdAt)));
        (p.comments || []).forEach((c) => {
          const key = c.id || (c.email + '|' + c.text + '|' + c.createdAt);
          if (!seen.has(key)) {
            seen.add(key);
            comments.push(c);
          }
        });
        merged.reactions = rx;
        merged.comments = comments;
        map.set(p.id, normalizePost(merged));
      }
    });
    return Array.from(map.values()).sort((a, b) =>
      String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
    );
  }

  async function listPosts() {
    const localPosts = (loadLocal().posts || []).map(normalizePost);
    // Prefer Anduril SQLite (shared, no Sheets quota), then GAS, then local
    const andu = await andurilLounge('/api/flotomations/lounge/list');
    if (andu && andu.ok && Array.isArray(andu.posts)) {
      _shared = true;
      const posts = mergePosts(andu.posts, localPosts);
      saveLocal({ posts });
      return { posts, shared: true, source: 'anduril' };
    }
    const remote = await gasPost({ action: 'loungeList' });
    if (remote && remote.ok && Array.isArray(remote.posts)) {
      _shared = true;
      // merge so a buggy sheet range cannot wipe reactions/comments saved locally
      const posts = mergePosts(remote.posts, localPosts);
      saveLocal({ posts });
      return { posts, shared: true, source: 'gas' };
    }
    _shared = false;
    return {
      posts: localPosts.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))),
      shared: false,
      source: 'local',
    };
  }

  async function persistPost(post) {
    // Always write local first so UI never loses a click
    const data = loadLocal();
    data.posts = data.posts || [];
    const i = data.posts.findIndex((p) => p.id === post.id);
    if (i >= 0) data.posts[i] = post;
    else data.posts.unshift(post);
    data.posts = data.posts.slice(0, 300);
    saveLocal(data);

    const andu = await andurilLounge('/api/flotomations/lounge/save', { post });
    if (andu && andu.ok) {
      _shared = true;
      // best-effort mirror to sheet for phones offline from Anduril
      gasPost({ action: 'loungeSave', post }).catch(() => {});
      return { ok: true, shared: true, post: andu.post || post, source: 'anduril' };
    }
    const remote = await gasPost({ action: 'loungeSave', post });
    if (remote && remote.ok) {
      _shared = true;
      return { ok: true, shared: true, post: remote.post || post, source: 'gas' };
    }
    return {
      ok: true,
      shared: false,
      post,
      source: 'local',
      warning: gasUrl()
        ? (remote.message || andu.message || 'Could not reach shared lounge — saved on this device only')
        : 'Shared lounge unreachable — saved on this browser only',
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
    // Prefer local cache first so UI doesn't lose the click if sheet list is laggy
    const data = loadLocal();
    let post = (data.posts || []).find((p) => p.id === postId);
    if (!post) {
      const listed = await listPosts();
      post = (listed.posts || []).find((p) => p.id === postId);
    }
    if (!post) return { ok: false, error: 'Post not found' };
    post = normalizePost(JSON.parse(JSON.stringify(post)));
    post.reactions = normalizeReactions(post.reactions);
    const key = REACTION_IDS.includes(reactionId) ? reactionId : 'love';
    const em = String(email || '').toLowerCase();
    // one reaction type toggle; keep multi-type allowed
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
    const t = String(text || '').trim();
    if (!t) return { ok: false, error: 'Empty comment' };
    const data = loadLocal();
    let post = (data.posts || []).find((p) => p.id === postId);
    if (!post) {
      const listed = await listPosts();
      post = (listed.posts || []).find((p) => p.id === postId);
    }
    if (!post) return { ok: false, error: 'Post not found' };
    post = normalizePost(JSON.parse(JSON.stringify(post)));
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
    const author = String(post.authorEmail || '').toLowerCase();
    if (!canModerate && author !== em) {
      return { ok: false, error: 'You can only delete your own posts' };
    }
    const data = loadLocal();
    data.posts = (data.posts || []).filter((p) => p.id !== postId);
    saveLocal(data);
    const andu = await andurilLounge('/api/flotomations/lounge/delete', { id: postId });
    if (andu && andu.ok) {
      gasPost({ action: 'loungeDelete', id: postId }).catch(() => {});
      return { ok: true, shared: true, source: 'anduril' };
    }
    const remote = await gasPost({ action: 'loungeDelete', id: postId });
    if (remote && remote.ok) return { ok: true, shared: true, source: 'gas' };
    return { ok: true, shared: false, warning: remote.message || andu.message || 'Deleted on this browser only' };
  }

  function isShared() {
    return !!_shared && !!gasUrl();
  }

  function reactionSvg(id) {
    const hit = REACTIONS.find((r) => r.id === id);
    const emoji = (hit && hit.emoji) || '❤️';
    return `<span class="rx-emoji" role="img" aria-label="${id}">${emoji}</span>`;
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
