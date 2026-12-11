/**
 * Manager lounge — posts, polls, cute custom reactions.
 */
(function (global) {
  const KEY = 'flotomations_manager_feed_v1';

  // Stable reaction ids (not unicode) so we can draw our own cute icons.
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

  // Migrate old emoji keys → ids if needed
  function normalizeReactions(reactions) {
    const out = {};
    const map = {
      '👍': 'clap',
      '❤️': 'love',
      '😂': 'crazy',
      '😮': 'wow',
      '😢': 'sad',
      '😡': 'angry',
      '🤮': 'puke',
      '🤢': 'puke',
      '🤯': 'crazy',
      '💩': 'hate',
      '👎': 'hate',
      '🔥': 'fire',
    };
    Object.entries(reactions || {}).forEach(([k, arr]) => {
      const id = map[k] || (REACTION_IDS.includes(k) ? k : null);
      if (!id) return;
      out[id] = Array.from(new Set([...(out[id] || []), ...(arr || [])]));
    });
    return out;
  }

  async function listPosts() {
    const data = load();
    return (data.posts || [])
      .map((p) => ({ ...p, reactions: normalizeReactions(p.reactions) }))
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

  async function toggleReaction(postId, email, reactionId) {
    const data = load();
    const post = (data.posts || []).find((p) => p.id === postId);
    if (!post) return { ok: false, error: 'Post not found' };
    post.reactions = normalizeReactions(post.reactions);
    const key = REACTION_IDS.includes(reactionId) ? reactionId : 'love';
    const em = String(email || '').toLowerCase();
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

  /** Inline SVG cute face for a reaction id */
  function reactionSvg(id) {
    const common =
      'xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="28" height="28" aria-hidden="true"';
    const faces = {
      love: `<svg ${common}><circle cx="32" cy="32" r="30" fill="#FFB7C5"/><circle cx="22" cy="26" r="4" fill="#5B2C2C"/><circle cx="42" cy="26" r="4" fill="#5B2C2C"/><path d="M20 40c4 8 20 8 24 0" fill="none" stroke="#5B2C2C" stroke-width="3" stroke-linecap="round"/><path d="M14 18c3-6 9-4 10 1M40 19c2-6 8-5 10 1" fill="none" stroke="#FF4D6D" stroke-width="3" stroke-linecap="round"/><circle cx="48" cy="38" r="5" fill="#FF8FAB" opacity=".9"/></svg>`,
      clap: `<svg ${common}><circle cx="32" cy="32" r="30" fill="#FFE08A"/><circle cx="22" cy="26" r="4" fill="#4A3728"/><circle cx="42" cy="26" r="4" fill="#4A3728"/><path d="M22 40c3 6 17 6 20 0" fill="none" stroke="#4A3728" stroke-width="3" stroke-linecap="round"/><path d="M8 30l8 4M56 30l-8 4M10 42l8 2M54 42l-8 2" stroke="#F59E0B" stroke-width="3" stroke-linecap="round"/></svg>`,
      fire: `<svg ${common}><circle cx="32" cy="34" r="28" fill="#FFD6A5"/><path d="M32 8c8 10 4 14 4 20 0 2 2 4 4 4-6 10-20 10-20-2 0-8 6-12 12-22z" fill="#FF6B35"/><path d="M30 22c3 4 2 7 2 10 0 1 1 2 2 2-3 5-10 5-10-1 0-4 3-6 6-11z" fill="#FFD166"/><circle cx="24" cy="30" r="3" fill="#4A3728"/><circle cx="40" cy="30" r="3" fill="#4A3728"/><path d="M24 42c3 5 13 5 16 0" fill="none" stroke="#4A3728" stroke-width="2.5" stroke-linecap="round"/></svg>`,
      wow: `<svg ${common}><circle cx="32" cy="32" r="30" fill="#C7F0FF"/><circle cx="22" cy="24" r="5" fill="#1E3A5F"/><circle cx="42" cy="24" r="5" fill="#1E3A5F"/><circle cx="22" cy="24" r="2" fill="#fff"/><circle cx="42" cy="24" r="2" fill="#fff"/><ellipse cx="32" cy="44" rx="7" ry="9" fill="#1E3A5F"/><circle cx="32" cy="46" r="3" fill="#FF8FAB"/></svg>`,
      sad: `<svg ${common}><circle cx="32" cy="32" r="30" fill="#B8C5FF"/><circle cx="22" cy="28" r="4" fill="#2C3E6B"/><circle cx="42" cy="28" r="4" fill="#2C3E6B"/><path d="M22 48c4-7 16-7 20 0" fill="none" stroke="#2C3E6B" stroke-width="3" stroke-linecap="round"/><path d="M18 22c2 4 6 4 8 0M38 22c2 4 6 4 8 0" fill="none" stroke="#7B8CDE" stroke-width="3" stroke-linecap="round"/></svg>`,
      angry: `<svg ${common}><circle cx="32" cy="32" r="30" fill="#FFADAD"/><path d="M14 20l14 6M50 20L36 26" stroke="#5B1A1A" stroke-width="3.5" stroke-linecap="round"/><circle cx="22" cy="30" r="4" fill="#5B1A1A"/><circle cx="42" cy="30" r="4" fill="#5B1A1A"/><path d="M24 46c5-4 11-4 16 0" fill="none" stroke="#5B1A1A" stroke-width="3" stroke-linecap="round"/><path d="M8 14l6 4M56 14l-6 4" stroke="#E63946" stroke-width="3" stroke-linecap="round"/></svg>`,
      hate: `<svg ${common}><circle cx="32" cy="32" r="30" fill="#D8B4FE"/><path d="M16 22l12 4M48 22L36 26" stroke="#3B0764" stroke-width="3" stroke-linecap="round"/><circle cx="22" cy="30" r="3.5" fill="#3B0764"/><circle cx="42" cy="30" r="3.5" fill="#3B0764"/><path d="M24 44h16" stroke="#3B0764" stroke-width="3" stroke-linecap="round"/><path d="M20 48l4-3 4 3 4-3 4 3 4-3" fill="none" stroke="#7C3AED" stroke-width="2" stroke-linecap="round"/></svg>`,
      crazy: `<svg ${common}><circle cx="32" cy="32" r="30" fill="#BBF7D0"/><circle cx="20" cy="26" r="6" fill="#fff" stroke="#14532D" stroke-width="2"/><circle cx="44" cy="26" r="6" fill="#fff" stroke="#14532D" stroke-width="2"/><circle cx="20" cy="26" r="2.5" fill="#14532D"/><circle cx="46" cy="26" r="2.5" fill="#14532D"/><path d="M22 42c2 8 18 8 22 0" fill="none" stroke="#14532D" stroke-width="3" stroke-linecap="round"/><path d="M12 14c8-2 10 6 8 8M52 14c-8-2-10 6-8 8" fill="none" stroke="#22C55E" stroke-width="3" stroke-linecap="round"/><circle cx="28" cy="44" r="2" fill="#FB7185"/><circle cx="36" cy="44" r="2" fill="#FB7185"/></svg>`,
      puke: `<svg ${common}><circle cx="32" cy="30" r="28" fill="#A7F3D0"/><circle cx="22" cy="24" r="4" fill="#064E3B"/><circle cx="42" cy="24" r="4" fill="#064E3B"/><path d="M20 36c4 2 8 8 12 8s8-6 12-8" fill="none" stroke="#064E3B" stroke-width="3" stroke-linecap="round"/><path d="M28 44c0 6 2 12 4 14 4-2 6-8 6-14" fill="#86EFAC"/><path d="M30 48c2 4 4 6 4 8" fill="none" stroke="#059669" stroke-width="2"/></svg>`,
      party: `<svg ${common}><circle cx="32" cy="34" r="26" fill="#FDE68A"/><path d="M18 10h28l-4 12H22z" fill="#A78BFA"/><circle cx="32" cy="8" r="4" fill="#F472B6"/><circle cx="22" cy="30" r="3.5" fill="#78350F"/><circle cx="42" cy="30" r="3.5" fill="#78350F"/><path d="M24 42c3 6 13 6 16 0" fill="none" stroke="#78350F" stroke-width="3" stroke-linecap="round"/><circle cx="10" cy="22" r="3" fill="#34D399"/><circle cx="54" cy="20" r="3" fill="#60A5FA"/><circle cx="50" cy="48" r="2.5" fill="#FB7185"/></svg>`,
    };
    return faces[id] || faces.love;
  }

  global.FlotoSocial = {
    REACTIONS,
    REACTION_IDS,
    reactionSvg,
    listPosts,
    createPost,
    toggleReaction,
    votePoll,
    addComment,
    deletePost,
  };
})(window);
