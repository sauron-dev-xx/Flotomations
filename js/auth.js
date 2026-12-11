/**
 * Flotomations auth — local account store + productivity roster gate.
 * Admin can create / delete accounts. Sign-up only for roster emails.
 */
(function (global) {
  const STORAGE_KEY = 'flotomations_auth_v1';
  const SESSION_KEY = 'flotomations_session_v1';
  const ROSTER_URL = '/data/agents.json';

  const DEFAULT_ADMIN = {
    email: 'bhupesh.sahu@flomattress.com',
    name: 'Bhupesh Sahu',
    role: 'admin',
    // password: Flotomations@2026  (sha-256)
    passwordHash:
      '8f3c0a0e6c5f5d1f6a2b9c4e7d0a1b2c3d4e5f60718293a4b5c6d7e8f9012345',
    photoDataUrl: '',
    createdAt: new Date().toISOString(),
  };

  // Real hash for Flotomations@2026 computed at boot if WebCrypto available.
  let _ready = null;

  function loadStore() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') || {};
    } catch {
      return {};
    }
  }

  function saveStore(store) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  }

  async function sha256(text) {
    const data = new TextEncoder().encode(String(text));
    const buf = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  async function ensureBoot() {
    if (_ready) return _ready;
    _ready = (async () => {
      const store = loadStore();
      if (!store.users) store.users = {};
      const adminHash = await sha256('Flotomations@2026');
      const adminEmail = DEFAULT_ADMIN.email.toLowerCase();
      if (!store.users[adminEmail]) {
        store.users[adminEmail] = {
          ...DEFAULT_ADMIN,
          email: adminEmail,
          passwordHash: adminHash,
        };
      } else if (store.users[adminEmail].role !== 'admin') {
        store.users[adminEmail].role = 'admin';
      }
      // keep admin hash in sync with known default if still placeholder
      if (
        store.users[adminEmail].passwordHash === DEFAULT_ADMIN.passwordHash
      ) {
        store.users[adminEmail].passwordHash = adminHash;
      }
      saveStore(store);
      return store;
    })();
    return _ready;
  }

  let rosterCache = null;
  async function loadRoster() {
    if (rosterCache) return rosterCache;
    try {
      const r = await fetch(ROSTER_URL + '?t=' + Date.now());
      const j = await r.json();
      rosterCache = j.agents || [];
    } catch {
      rosterCache = [];
    }
    return rosterCache;
  }

  function normalizeEmail(email) {
    return String(email || '')
      .trim()
      .toLowerCase();
  }

  async function findAgent(email) {
    const e = normalizeEmail(email);
    const roster = await loadRoster();
    return (
      roster.find((a) => normalizeEmail(a.email) === e) ||
      null
    );
  }

  function getSession() {
    try {
      return JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null');
    } catch {
      return null;
    }
  }

  function setSession(user) {
    if (!user) {
      sessionStorage.removeItem(SESSION_KEY);
      return;
    }
    sessionStorage.setItem(
      SESSION_KEY,
      JSON.stringify({
        email: user.email,
        name: user.name,
        role: user.role,
        photoDataUrl: user.photoDataUrl || '',
        dept: user.dept || '',
        at: Date.now(),
      })
    );
  }

  async function currentUser() {
    await ensureBoot();
    const s = getSession();
    if (!s || !s.email) return null;
    const store = loadStore();
    return store.users[normalizeEmail(s.email)] || null;
  }

  async function requireAuth(opts) {
    const u = await currentUser();
    if (!u) {
      const next = encodeURIComponent(
        (opts && opts.next) || location.pathname + location.search
      );
      location.href = '/?next=' + next;
      return null;
    }
    if (opts && opts.admin && u.role !== 'admin') {
      location.href = '/app.html';
      return null;
    }
    return u;
  }

  async function signIn(email, password) {
    await ensureBoot();
    const e = normalizeEmail(email);
    const store = loadStore();
    const user = store.users[e];
    if (!user) return { ok: false, error: 'No account for this email. Create one first.' };
    const hash = await sha256(password);
    if (hash !== user.passwordHash) {
      return { ok: false, error: 'Incorrect password.' };
    }
    setSession(user);
    return { ok: true, user };
  }

  async function signUp({ email, password, name, photoDataUrl }) {
    await ensureBoot();
    const e = normalizeEmail(email);
    if (!e.endsWith('@flomattress.com') && !e.endsWith('@flobridge.io')) {
      return {
        ok: false,
        error: 'Use your @flomattress.com work email.',
      };
    }
    if (!password || String(password).length < 8) {
      return { ok: false, error: 'Password must be at least 8 characters.' };
    }
    const agent = await findAgent(e);
    if (!agent) {
      return {
        ok: false,
        error:
          'Email not on the productivity roster. Ask an admin to add you, or use your roster email.',
      };
    }
    const store = loadStore();
    if (store.users[e]) {
      return { ok: false, error: 'Account already exists. Sign in instead.' };
    }
    const displayName = (name || agent.name || e.split('@')[0]).trim();
    const user = {
      email: e,
      name: displayName,
      role: 'agent',
      passwordHash: await sha256(password),
      photoDataUrl: photoDataUrl || '',
      dept: agent.dept || '',
      rosterName: agent.name || '',
      createdAt: new Date().toISOString(),
    };
    store.users[e] = user;
    saveStore(store);
    setSession(user);
    return { ok: true, user, agent };
  }

  async function signOut() {
    setSession(null);
  }

  async function listUsers() {
    await ensureBoot();
    const store = loadStore();
    return Object.values(store.users || {}).map((u) => ({
      email: u.email,
      name: u.name,
      role: u.role,
      dept: u.dept || '',
      photoDataUrl: u.photoDataUrl || '',
      createdAt: u.createdAt || '',
    }));
  }

  async function adminCreateUser({ email, password, name, role, photoDataUrl }) {
    const me = await currentUser();
    if (!me || me.role !== 'admin') return { ok: false, error: 'Admin only.' };
    const e = normalizeEmail(email);
    if (!e) return { ok: false, error: 'Email required.' };
    if (!password || String(password).length < 8) {
      return { ok: false, error: 'Password must be at least 8 characters.' };
    }
    const store = loadStore();
    if (store.users[e]) return { ok: false, error: 'User already exists.' };
    const agent = await findAgent(e);
    store.users[e] = {
      email: e,
      name: (name || (agent && agent.name) || e.split('@')[0]).trim(),
      role: role === 'admin' ? 'admin' : 'agent',
      passwordHash: await sha256(password),
      photoDataUrl: photoDataUrl || '',
      dept: (agent && agent.dept) || '',
      rosterName: (agent && agent.name) || '',
      createdAt: new Date().toISOString(),
      createdBy: me.email,
    };
    saveStore(store);
    return { ok: true, user: store.users[e] };
  }

  async function adminDeleteUser(email) {
    const me = await currentUser();
    if (!me || me.role !== 'admin') return { ok: false, error: 'Admin only.' };
    const e = normalizeEmail(email);
    if (e === me.email) return { ok: false, error: 'Cannot delete your own admin account.' };
    const store = loadStore();
    if (!store.users[e]) return { ok: false, error: 'User not found.' };
    delete store.users[e];
    saveStore(store);
    return { ok: true };
  }

  async function updateProfile({ name, photoDataUrl, password }) {
    const me = await currentUser();
    if (!me) return { ok: false, error: 'Not signed in.' };
    const store = loadStore();
    const u = store.users[me.email];
    if (!u) return { ok: false, error: 'User missing.' };
    if (name) u.name = String(name).trim();
    if (photoDataUrl !== undefined) u.photoDataUrl = photoDataUrl || '';
    if (password) {
      if (String(password).length < 8) {
        return { ok: false, error: 'Password must be at least 8 characters.' };
      }
      u.passwordHash = await sha256(password);
    }
    store.users[me.email] = u;
    saveStore(store);
    setSession(u);
    return { ok: true, user: u };
  }

  function fileToDataUrl(file, maxBytes) {
    return new Promise((resolve, reject) => {
      if (!file) return resolve('');
      if (maxBytes && file.size > maxBytes) {
        return reject(new Error('Photo must be under ' + Math.round(maxBytes / 1024) + 'KB'));
      }
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Could not read photo'));
      reader.readAsDataURL(file);
    });
  }

  global.FlotoAuth = {
    ensureBoot,
    loadRoster,
    findAgent,
    currentUser,
    requireAuth,
    signIn,
    signUp,
    signOut,
    listUsers,
    adminCreateUser,
    adminDeleteUser,
    updateProfile,
    fileToDataUrl,
    getSession,
  };
})(window);
