/**
 * Flotomations auth — local accounts + productivity roster gate.
 */
(function (global) {
  const STORAGE_KEY = 'flotomations_auth_v1';
  const SESSION_KEY = 'flotomations_session_v1';
  const ROSTER_URL = '/data/agents.json';
  const DEFAULT_SEED_PASSWORD = 'Flotomations@2026';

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
      // seed known managers (password default only if new)
      try {
        // teams.json loaded later by UI; hardcode core managers here for boot
        const coreManagers = [
          { email: 'mansi.revagade@flomattress.com', name: 'Mansi', teamId: 'mansi', teamName: 'Order Confirmation' },
          { email: 'heth.kansara@flomattress.com', name: 'Heth', teamId: 'heth', teamName: 'Availability / Cancellations' },
          { email: 'karan@flomattress.com', name: 'Karan', teamId: 'karan', teamName: 'Social Media' },
          { email: 'momin.shaikh@flomattress.com', name: 'Momin', teamId: 'momin', teamName: 'Delivery / RTO' },
        ];
        for (const m of coreManagers) {
          const em = m.email.toLowerCase();
          if (!store.users[em]) {
            store.users[em] = {
              email: em,
              name: m.name,
              role: 'manager',
              canRefund: true,
              canDispatch: true,
              canViewRefunds: true,
              canViewMoria: true,
              canManageAccounts: true,
              teamId: m.teamId,
              teamName: m.teamName,
              managerEmail: em,
              passwordHash: adminHash,
              photoDataUrl: '',
              dept: m.teamName,
              createdAt: new Date().toISOString(),
            };
          } else if (store.users[em].role === 'agent') {
            // do not demote admins; promote plain agents only if never customized
            // leave existing role; UI can set manager
          }
        }
      } catch (e) {}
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
        canViewMoria: (user.role === 'admin' || user.role === 'manager') ? true : !!user.canViewMoria,
        canManageAccounts: user.role === 'admin' || user.role === 'manager' || !!user.canManageAccounts,
        teamId: user.teamId || '',
        teamName: user.teamName || '',
        managerEmail: user.managerEmail || '',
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
    let user = store.users[e];
    const hash = await sha256(password);
    const seedHash = await sha256(DEFAULT_SEED_PASSWORD);

    // Accounts are stored in THIS browser only (localStorage). A password set
    // on a laptop does not exist on a phone until that browser has an account.
    if (!user) {
      const agent = await findAgent(e);
      if (!agent) {
        return {
          ok: false,
          error:
            'No access for this email — it is not on the productivity roster. Ask admin to add you, then sign in.',
        };
      }
      // First login on this device: default seed password provisions the account.
      if (hash === seedHash) {
        user = {
          email: e,
          name: agent.name || e.split('@')[0],
          role: 'agent',
          canRefund: true,
          canDispatch: true,
          canViewRefunds: false,
          canViewMoria: false,
          canManageAccounts: false,
          passwordHash: seedHash,
          photoDataUrl: '',
          dept: agent.dept || '',
          createdAt: new Date().toISOString(),
          provisionedOnLogin: true,
        };
        store.users[e] = user;
        saveStore(store);
      } else {
        return {
          ok: false,
          error:
            'No account on THIS device yet (passwords do not sync across phones/laptops). ' +
            'First login here uses the default password Flotomations@2026 — then change it under profile. ' +
            'If that is rejected, the password you typed is wrong for an existing account on this device.',
        };
      }
    }

    if (hash !== user.passwordHash) {
      // Wrong password on an account that DOES exist here
      const maybeSeed = hash === seedHash;
      return {
        ok: false,
        error: maybeSeed
          ? 'Incorrect password. This device already has an account with a different password (not the default). Use that password, or ask admin to Reset password on Admin → Directory (on this same browser).'
          : 'Incorrect password. Try again, or ask admin to Reset password on the Admin page (must be done on this browser).',
      };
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
      canViewMoria: (u.role === 'admin' || u.role === 'manager') ? true : !!u.canViewMoria,
      canManageAccounts: u.role === 'admin' || u.role === 'manager' || !!u.canManageAccounts,
      teamId: u.teamId || '',
      teamName: u.teamName || '',
      managerEmail: u.managerEmail || '',
      dept: u.dept || '',
      photoDataUrl: u.photoDataUrl || '',
      createdAt: u.createdAt || '',
      lastLoginAt: u.lastLoginAt || '',
    }));
  }

  async function adminCreateUser({ email, password, name, role, photoDataUrl, canRefund, canDispatch, canViewRefunds, canViewMoria, canManageAccounts, teamId, teamName, managerEmail }) {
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
    const r = (role || 'agent').toLowerCase();
    const isAdmin = r === 'admin';
    const isManager = r === 'manager';
    store.users[e] = {
      email: e,
      name: (name || (agent && agent.name) || e.split('@')[0]).trim(),
      role: isAdmin ? 'admin' : isManager ? 'manager' : 'agent',
      canRefund: isAdmin || isManager ? true : canRefund !== false,
      canDispatch: isAdmin || isManager ? true : canDispatch !== false,
      canViewRefunds: isAdmin || isManager ? true : !!canViewRefunds,
      canViewMoria: isAdmin || isManager ? true : !!canViewMoria,
      canManageAccounts: isAdmin || isManager ? true : !!canManageAccounts,
      teamId: teamId || '',
      teamName: teamName || '',
      managerEmail: managerEmail || (isManager ? e : ''),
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
    if (!me) return { ok: false, error: 'Not signed in.' };
    const canManage = me.role === 'admin' || me.role === 'manager' || me.canManageAccounts;
    if (!canManage) return { ok: false, error: 'Managers/admins only.' };
    const e = normalizeEmail(email);
    const store = loadStore();
    const u = store.users[e];
    if (!u) return { ok: false, error: 'User not found.' };
    // managers cannot elevate to admin or edit other managers/admins
    if (me.role !== 'admin') {
      if (u.role === 'admin' || u.role === 'manager') return { ok: false, error: 'Managers can only edit agents.' };
      if (flags.role === 'admin' || flags.role === 'manager') return { ok: false, error: 'Managers cannot assign manager/admin.' };
      // optional: restrict to same team
      if (me.teamId && u.teamId && u.teamId !== me.teamId && u.managerEmail !== me.email) {
        // allow if unassigned or mapped to this manager
        if (u.managerEmail && u.managerEmail !== me.email) {
          return { ok: false, error: 'Not on your team.' };
        }
      }
    }
    if (flags.role === 'admin' || flags.role === 'manager' || flags.role === 'agent') u.role = flags.role;
    ['canRefund','canDispatch','canViewRefunds','canViewMoria','canManageAccounts'].forEach((k) => {
      if (k in flags) u[k] = !!flags[k];
    });
    if ('teamId' in flags) u.teamId = flags.teamId || '';
    if ('teamName' in flags) u.teamName = flags.teamName || '';
    if ('managerEmail' in flags) u.managerEmail = normalizeEmail(flags.managerEmail || '');
    if (u.role === 'admin') {
      u.canRefund = u.canDispatch = u.canViewRefunds = u.canViewMoria = u.canManageAccounts = true;
    }
    if (u.role === 'manager') {
      u.canManageAccounts = true;
      u.canViewRefunds = true;
      u.canViewMoria = true;
      u.canRefund = true;
      u.canDispatch = true;
    }
    store.users[e] = u;
    saveStore(store);
    return { ok: true, user: u };
  }

  async function adminSaveDirectory(rows) {
    const me = await currentUser();
    if (!me || (me.role !== 'admin' && me.role !== 'manager')) {
      return { ok: false, error: 'Managers/admins only.' };
    }
    const store = loadStore();
    let n = 0;
    for (const row of rows || []) {
      const e = normalizeEmail(row.email);
      if (!store.users[e]) continue;
      const res = await adminUpdateAccess(e, row);
      if (res.ok) n++;
    }
    return { ok: true, saved: n };
  }

  async function adminDeleteUser(email) {
    const me = await currentUser();
    if (!me) return { ok: false, error: 'Not signed in.' };
    if (!(me.role === 'admin' || me.role === 'manager')) return { ok: false, error: 'Managers/admins only.' };
    const e = normalizeEmail(email);
    if (e === me.email) return { ok: false, error: 'Cannot delete your own account.' };
    const store = loadStore();
    const u = store.users[e];
    if (!u) return { ok: false, error: 'User not found.' };
    if (me.role !== 'admin' && u.role !== 'agent') {
      return { ok: false, error: 'Managers can only delete agents.' };
    }
    delete store.users[e];
    saveStore(store);
    return { ok: true };
  }

  async function adminResetPassword(email, newPassword) {
    const me = await currentUser();
    if (!me || me.role !== 'admin') return { ok: false, error: 'Admin only.' };
    const e = normalizeEmail(email);
    if (!e) return { ok: false, error: 'Email required.' };
    if (!newPassword || String(newPassword).length < 8) {
      return { ok: false, error: 'Password must be at least 8 characters.' };
    }
    const store = loadStore();
    let u = store.users[e];
    let created = false;
    if (!u) {
      // Create the account on THIS browser so reset actually works before first login
      const agent = await findAgent(e);
      u = {
        email: e,
        name: (agent && agent.name) || e.split('@')[0],
        role: 'agent',
        canRefund: true,
        canDispatch: true,
        canViewRefunds: false,
        canViewMoria: false,
        canManageAccounts: false,
        passwordHash: '',
        photoDataUrl: '',
        dept: (agent && agent.dept) || '',
        createdAt: new Date().toISOString(),
        createdByAdminReset: true,
      };
      created = true;
    }
    u.passwordHash = await sha256(String(newPassword));
    u.passwordResetAt = new Date().toISOString();
    u.passwordResetBy = me.email;
    store.users[e] = u;
    saveStore(store);
    return {
      ok: true,
      email: e,
      created,
      message: created
        ? 'Account created on this browser and password set. They must sign in on THIS same browser/device with the new password (accounts do not sync across devices).'
        : 'Password updated on this browser. They must use it on this same device/browser.',
    };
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
    adminSaveDirectory,
    adminDeleteUser,
    adminResetPassword,
    updateProfile,
    fileToDataUrl,
    getSession,
    DEFAULT_SEED_PASSWORD,
  };
})(window);
