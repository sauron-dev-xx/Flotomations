/**
 * Flotomations auth — local accounts + productivity roster gate.
 */
(function (global) {
  const STORAGE_KEY = 'flotomations_auth_v1';
  const SESSION_KEY = 'flotomations_session_v1';
  const ROSTER_URL = '/data/agents.json';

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
    const buf = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(String(text))
    );
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  function normalizeEmail(email) {
    return String(email || '')
      .trim()
      .toLowerCase();
  }

  let _boot;
  async function ensureBoot() {
    if (_boot) return _boot;
    _boot = (async () => {
      const store = loadStore();
      if (!store.users) store.users = {};
      const adminHash = await sha256('Flotomations@2026');
      const seedAdmins = [
        { email: 'customer.experience@flomattress.com', name: 'Nazgul', dept: 'CX' },
        { email: 'bhupesh.sahu@flomattress.com', name: 'Bhupesh Sahu', dept: 'Admin' },
      ];
      for (const seed of seedAdmins) {
        const email = seed.email;
        if (!store.users[email]) {
          store.users[email] = {
            email,
            name: seed.name,
            role: 'admin',
            canRefund: true,
            canDispatch: true,
            canViewRefunds: true,
            canViewMoria: true,
            passwordHash: adminHash,
            photoDataUrl: '',
            dept: seed.dept,
            createdAt: new Date().toISOString(),
          };
        } else {
          // promote / repair admin flags (does not reset password if already set)
          store.users[email].role = 'admin';
          store.users[email].canRefund = true;
          store.users[email].canDispatch = true;
          store.users[email].canViewRefunds = true;
          store.users[email].canViewMoria = true;
          if (!store.users[email].name) store.users[email].name = seed.name;
          if (!store.users[email].passwordHash || store.users[email].passwordHash.length < 40) {
            store.users[email].passwordHash = adminHash;
          }
        }
      }
      saveStore(store);
      return store;
    })();
    return _boot;
  }

  let rosterCache = null;
  async function loadRoster() {
    if (rosterCache) return rosterCache;
    try {
      const j = await (await fetch(ROSTER_URL + '?t=' + Date.now())).json();
      rosterCache = j.agents || [];
    } catch {
      rosterCache = [];
    }
    return rosterCache;
  }
  async function findAgent(email) {
    const e = normalizeEmail(email);
    const roster = await loadRoster();
    return roster.find((a) => normalizeEmail(a.email) === e) || null;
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
        canRefund: user.role === 'admin' ? true : user.canRefund !== false,
        canDispatch: user.role === 'admin' ? true : user.canDispatch !== false,
        canViewRefunds: user.role === 'admin' ? true : !!user.canViewRefunds,
        canViewMoria: user.role === 'admin' ? true : !!user.canViewMoria,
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
      location.href = '/app';
      return null;
    }
    return u;
  }

  async function signIn(email, password) {
    await ensureBoot();
    const e = normalizeEmail(email);
    if (!e) return { ok: false, error: 'Email is required.' };
    if (!password) return { ok: false, error: 'Password is required.' };
    const store = loadStore();
    const user = store.users[e];
    if (!user) {
      return {
        ok: false,
        error: 'No account for this email. Use Create Account (work email on roster) or ask admin.',
      };
    }
    const hash = await sha256(password);
    if (hash !== user.passwordHash) {
      return { ok: false, error: 'Incorrect password.' };
    }
    user.lastLoginAt = new Date().toISOString();
    store.users[e] = user;
    saveStore(store);
    setSession(user);
    return { ok: true, user };
  }

  async function signUp({ email, password, name, photoDataUrl }) {
    await ensureBoot();
    const e = normalizeEmail(email);
    if (!e) return { ok: false, error: 'Email is required.' };
    if (!e.endsWith('@flomattress.com')) {
      return {
        ok: false,
        error: 'Use your @flomattress.com work email (not Gmail).',
      };
    }
    if (!password || String(password).length < 8) {
      return { ok: false, error: 'Password must be at least 8 characters.' };
    }
    if (!name || String(name).trim().length < 2) {
      return { ok: false, error: 'Full name is required.' };
    }
    const agent = await findAgent(e);
    if (!agent) {
      return {
        ok: false,
        error:
          'This email is not on the productivity roster. Ask an admin to create your account at /admin.',
      };
    }
    const store = loadStore();
    if (store.users[e]) {
      return { ok: false, error: 'Account already exists. Sign in instead.' };
    }
    const user = {
      email: e,
      name: String(name).trim(),
      role: 'agent',
      passwordHash: await sha256(password),
      photoDataUrl: photoDataUrl || '',
      dept: agent.dept || '',
      rosterName: agent.name || '',
      createdAt: new Date().toISOString(),
    };
    user.lastLoginAt = new Date().toISOString();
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
    return Object.values(loadStore().users || {}).map((u) => ({
      email: u.email,
      name: u.name,
      role: u.role,
      canRefund: u.role === 'admin' ? true : u.canRefund !== false,
      canDispatch: u.role === 'admin' ? true : u.canDispatch !== false,
      canViewRefunds: u.role === 'admin' ? true : !!u.canViewRefunds,
      canViewMoria: u.role === 'admin' ? true : !!u.canViewMoria,
      dept: u.dept || '',
      photoDataUrl: u.photoDataUrl || '',
      createdAt: u.createdAt || '',
      lastLoginAt: u.lastLoginAt || '',
    }));
  }

  async function adminCreateUser({ email, password, name, role, photoDataUrl, canRefund, canDispatch, canViewRefunds, canViewMoria }) {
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
    const isAdmin = role === 'admin';
    store.users[e] = {
      email: e,
      name: (name || (agent && agent.name) || e.split('@')[0]).trim(),
      role: isAdmin ? 'admin' : 'agent',
      canRefund: isAdmin ? true : canRefund !== false,
      canDispatch: isAdmin ? true : canDispatch !== false,
      canViewRefunds: isAdmin ? true : !!canViewRefunds,
      canViewMoria: isAdmin ? true : !!canViewMoria,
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

  async function adminUpdateAccess(email, flags) {
    const me = await currentUser();
    if (!me || me.role !== 'admin') return { ok: false, error: 'Admin only.' };
    const e = normalizeEmail(email);
    const store = loadStore();
    const u = store.users[e];
    if (!u) return { ok: false, error: 'User not found.' };
    if (flags.role === 'admin' || flags.role === 'agent') u.role = flags.role;
    ['canRefund','canDispatch','canViewRefunds','canViewMoria'].forEach((k) => {
      if (k in flags) u[k] = !!flags[k];
    });
    if (u.role === 'admin') {
      u.canRefund = u.canDispatch = u.canViewRefunds = u.canViewMoria = true;
    }
    store.users[e] = u;
    saveStore(store);
    return { ok: true, user: u };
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
        return reject(
          new Error('Photo must be under ' + Math.round(maxBytes / 1024) + 'KB')
        );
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
    adminUpdateAccess,
    adminDeleteUser,
    updateProfile,
    fileToDataUrl,
    getSession,
  };
})(window);
