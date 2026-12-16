/**
 * Flotomations auth — shared passwords via Apps Script AuthUsers sheet.
 * LocalStorage is a cache only; source of truth is Google Sheet "AuthUsers".
 */
(function (global) {
  const STORAGE_KEY = 'flotomations_auth_v1';
  const SESSION_KEY = 'flotomations_session_v1';
  const ROSTER_URL = '/data/agents.json';
  const BRIDGE_URL = '/data/sheet_bridge.json';
  // Accounts made by anyone other than these two wait for approval.
  const ACCOUNT_APPROVERS = ['customer.experience@flomattress.com', 'bhupesh.sahu@flomattress.com'];
  const PENDING_DEPT = 'Pending approval';

  function isPendingUser(user) {
    return !!user && String(user.dept || '').toLowerCase() === PENDING_DEPT.toLowerCase();
  }

  async function notifyApprover(user, byEmail, kind) {
    const base = String(localStorage.getItem('floto_anduril_url') || 'http://127.0.0.1:8000').replace(/\/$/, '');
    try {
      await Promise.race([
        fetch(base + '/api/flotomations/signup_approval', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: user.email, name: user.name, role: user.role,
            by: byEmail || '', kind: kind || 'created',
          }),
        }).then((r) => r.json()),
        new Promise((r) => setTimeout(() => r(null), 2500)),
      ]);
    } catch (e) {}
  }
  const DEFAULT_GAS_URL =
    'https://script.google.com/macros/s/AKfycbwWaIa8k5_dF9rtWGCcm95drorFAsUJ4IlizFRva3znpLchXxvBOo_agNnFNpsQ8uid/exec';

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

  let bridgeCache = null;
  async function loadBridge() {
    if (bridgeCache) return bridgeCache;
    try {
      bridgeCache = await (await fetch(BRIDGE_URL + '?t=' + Date.now())).json();
    } catch {
      bridgeCache = {};
    }
    return bridgeCache;
  }
  function normalizeGasUrl(raw) {
    let u = String(raw || '').trim();
    if (!u) return '';
    // heal truncated pastes
    if (u.indexOf('/exec') < 0 && u.indexOf('script.google.com') >= 0) {
      if (!u.endsWith('/')) u += '/';
      if (u.indexOf('/exec') < 0) u = u.replace(/\/?$/, '/exec');
    }
    return u;
  }
  async function gasUrl() {
    const local = normalizeGasUrl(localStorage.getItem('floto_gas_url') || '');
    const bridge = await loadBridge();
    const shared = normalizeGasUrl(bridge.gas_web_app_url || '');
    return shared || local || DEFAULT_GAS_URL;
  }

  function andurilAuthUrl(action) {
    const base = (localStorage.getItem('floto_anduril_url') || 'http://127.0.0.1:8000').replace(/\/$/, '');
    const map = {
      authVerify: '/api/flotomations/auth/verify',
      authUpsert: '/api/flotomations/auth/upsert',
      authReset: '/api/flotomations/auth/reset',
      authList: '/api/flotomations/auth/list',
      authDelete: '/api/flotomations/auth/delete',
      authEvents: '/api/flotomations/auth/events',
      authChangeOwn: '/api/flotomations/auth/change_own',
      authForgot: '/api/flotomations/auth/forgot',
      teamView: '/api/flotomations/team/view',
      teamClaim: '/api/flotomations/team/claim',
      accountCreated: '/api/flotomations/auth/account_created',
    };
    return base + (map[action] || '/api/flotomations/auth/verify');
  }

  async function postAndurilAuth(payload) {
    const action = String(payload.action || '');
    try {
      const res = await fetch(andurilAuthUrl(action), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) return { ok: false, message: 'Anduril auth HTTP ' + res.status };
      return await res.json();
    } catch (e) {
      return { ok: false, networkError: true, message: String(e.message || e) };
    }
  }

  async function postGas(payload) {
    const action = String(payload.action || '');
    const isAuth = action.indexOf('auth') === 0;
    // Auth: prefer Anduril SQLite (no Sheets quota) when reachable
    if (isAuth) {
      const anduFirst = await postAndurilAuth(payload);
      if (anduFirst && anduFirst.ok) return anduFirst;
      if (anduFirst && (anduFirst.code === 'BAD_PASSWORD' || anduFirst.code === 'NO_ACCOUNT')) {
        // still try GAS in case devices only synced there
      } else if (anduFirst && !anduFirst.networkError && anduFirst.ok === false && anduFirst.code) {
        // keep going to GAS
      }
    }
    const url = await gasUrl();
    let gasResult = null;
    if (url) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(payload),
          redirect: 'follow',
        });
        const text = await res.text();
        let data = {};
        try {
          data = JSON.parse(text);
        } catch {
          gasResult = {
            ok: false,
            message:
              'Auth bridge returned non-JSON. Redeploy Apps Script (tools/flotomations_sheets_backend.gs) as Web App → Anyone.',
            raw: text.slice(0, 180),
          };
          data = gasResult;
        }
        if (data && data.message && String(data.message).indexOf('Unknown action') >= 0) {
          gasResult = {
            ok: false,
            code: 'GAS_OLD',
            message:
              'Shared auth is not on the live Apps Script yet. Open the refund sheet → Extensions → Apps Script → paste latest flotomations_sheets_backend.gs → Deploy → Manage deployments → New version (Anyone).',
          };
        } else {
          gasResult = data;
        }
        if (gasResult && gasResult.ok) return gasResult;
        // fall through to Anduril if GAS missing auth actions / failed soft
        if (!(gasResult && (gasResult.code === 'GAS_OLD' || gasResult.code === 'NO_ACCOUNT' || gasResult.code === 'BAD_PASSWORD' || gasResult.ok === false))) {
          return gasResult;
        }
        if (gasResult.code === 'BAD_PASSWORD' || gasResult.code === 'NO_ACCOUNT') {
          // Prefer authoritative shared answers when GAS is current
          if (gasResult.code === 'BAD_PASSWORD') return gasResult;
          // NO_ACCOUNT on current GAS is authoritative — still try Anduril only if GAS_OLD
        }
        if (gasResult.code !== 'GAS_OLD' && gasResult.code !== 'NO_ACCOUNT') {
          // keep going only for GAS_OLD / unreachable
        }
        if (gasResult.code === 'BAD_PASSWORD') return gasResult;
        if (gasResult.code === 'NO_ACCOUNT' && !String(gasResult.message || '').includes('Unknown')) {
          // GAS is live and says no account — still try Anduril sheet (same sheet) in case
        }
      } catch (e) {
        gasResult = {
          ok: false,
          message: 'Cannot reach Apps Script (' + (e.message || e) + ').',
          networkError: true,
        };
      }
    }

    // Anduril fallback (same AuthUsers Google Sheet)
    const andu = await postAndurilAuth(payload);
    if (andu && andu.ok) return andu;
    if (andu && (andu.code === 'BAD_PASSWORD' || andu.code === 'NO_ACCOUNT')) return andu;

    return (
      gasResult ||
      andu || {
        ok: false,
        message: 'Sheet bridge URL missing and Anduril auth unreachable.',
        localOnly: true,
      }
    );
  }

  function cacheUser(user, passwordHash) {
    if (!user || !user.email) return;
    const store = loadStore();
    if (!store.users) store.users = {};
    const e = normalizeEmail(user.email);
    store.users[e] = {
      ...(store.users[e] || {}),
      ...user,
      email: e,
      passwordHash: passwordHash || (store.users[e] && store.users[e].passwordHash) || '',
      photoDataUrl: (store.users[e] && store.users[e].photoDataUrl) || user.photoDataUrl || '',
    };
    saveStore(store);
  }

  let _boot;
  async function ensureBoot() {
    if (_boot) return _boot;
    _boot = (async () => {
      // Role shape only — never a password. This used to stamp the shared
      // seed hash onto the two admin records and broadcast an `authReset`
      // for them on every page load, which put the default password back on
      // AuthUsers whenever that tab was empty.
      const store = loadStore();
      if (!store.users) store.users = {};
      const seedAdmins = [
        { email: 'customer.experience@flomattress.com', name: 'Nazgul', dept: 'CX' },
        { email: 'bhupesh.sahu@flomattress.com', name: 'Bhupesh Sahu', dept: 'Admin' },
      ];
      for (const seed of seedAdmins) {
        const u = store.users[seed.email];
        if (!u) continue;
        u.role = 'admin';
        u.canRefund = true;
        u.canDispatch = true;
        u.canViewRefunds = true;
        u.canViewMoria = true;
        u.canManageAccounts = true;
        if (!u.name) u.name = seed.name;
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
        canViewMoria: user.role === 'admin' || user.role === 'manager' ? true : !!user.canViewMoria,
        canManageAccounts: user.role === 'admin' || user.role === 'manager' || !!user.canManageAccounts,
        canLounge: user.role === 'admin' || user.role === 'manager' || user.canLounge !== false,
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
      const next = encodeURIComponent((opts && opts.next) || location.pathname + location.search);
      location.href = '/?next=' + next;
      return null;
    }
    if (opts && opts.admin && u.role !== 'admin') {
      location.href = '/app';
      return null;
    }
    return u;
  }


  function isManagerOrAdmin(user) {
    if (!user) return false;
    const role = String(user.role || '').toLowerCase();
    return role === 'admin' || role === 'manager' || user.canManageAccounts === true;
  }

  async function adminCreds() {
    const me = await currentUser();
    if (!me || !isManagerOrAdmin(me)) return null;
    const store = loadStore();
    const u = store.users[normalizeEmail(me.email)];
    if (!u || !u.passwordHash) return null;
    return { adminEmail: u.email, adminPasswordHash: u.passwordHash };
  }

  async function signIn(email, password) {
    await ensureBoot();
    const e = normalizeEmail(email);
    if (!e) return { ok: false, error: 'Email is required.' };
    if (!password) return { ok: false, error: 'Password is required.' };
    const hash = await sha256(password);

    function finish(user, extra) {
      const store = loadStore();
      const u = Object.assign({}, user, {
        email: normalizeEmail(user.email || e),
        lastLoginAt: new Date().toISOString(),
      });
      // keep hash locally for offline
      const prev = store.users[u.email] || {};
      store.users[u.email] = Object.assign({}, prev, u, { passwordHash: hash });
      saveStore(store);
      setSession(store.users[u.email]);
      return Object.assign({ ok: true, user: store.users[u.email] }, extra || {});
    }

    // 1) Anduril SQLite first (fast, source of truth on office network)
    try {
      const andu = await Promise.race([
        postAndurilAuth({ action: 'authVerify', email: e, passwordHash: hash }),
        new Promise((resolve) => setTimeout(() => resolve({ ok: false, timeout: true }), 2500)),
      ]);
      if (andu && andu.ok && andu.user) {
        return finish(andu.user, { shared: true, source: andu.source || 'anduril' });
      }
      // wrong password from Anduril is authoritative when it answered
      if (andu && andu.ok === false && /incorrect|bad_password|password/i.test(String(andu.message || andu.error || '')) && !andu.timeout) {
        // still try GAS in case Anduril stale — but prefer clear error if both fail
        var anduBad = true;
      }
    } catch (err) {
      var anduErr = err;
    }

    // 2) GAS AuthUsers (phones / public) with short timeout so login never hangs
    let remote = null;
    try {
      // 4s was tuned for a warm deployment. A freshly published Apps Script
      // web app takes 10–20s on its first request, so the first person to
      // sign in after every deploy was told "could not reach the sign-in
      // service" while the call was still coming back fine.
      remote = await Promise.race([
        postGas({ action: 'authVerify', email: e, passwordHash: hash }),
        new Promise((resolve) => setTimeout(() => resolve({ ok: false, timeout: true, networkError: true, message: 'Auth bridge slow' }), 20000)),
      ]);
    } catch (err) {
      remote = { ok: false, networkError: true, message: String(err && err.message || err) };
    }
    if (remote && remote.ok && remote.user) {
      cacheUser(remote.user, hash);
      return finish(remote.user, { shared: true, source: 'gas' });
    }

    // No device-cache or roster fallback. Both used to sign people in:
    // the cache accepted whatever password that browser last used, and the
    // roster path let ANY address in data/agents.json log in with the shared
    // seed password and silently reset the real one back to it. An account
    // exists for everyone now, so only AuthUsers may say yes.
    if (remote && remote.ok === false && !remote.networkError && !remote.timeout) {
      return { ok: false, error: remote.message || 'Incorrect email or password.' };
    }
    if (typeof anduBad !== 'undefined' && anduBad) {
      return { ok: false, error: 'Incorrect password.' };
    }
    return {
      ok: false,
      error: 'Could not reach the sign-in service. Check your connection and try again.',
    };
  }


  async function signUp({ email, password, name, photoDataUrl }) {
    await ensureBoot();
    const e = normalizeEmail(email);
    if (!e) return { ok: false, error: 'Email is required.' };
    if (!e.endsWith('@flomattress.com')) {
      return { ok: false, error: 'Use your @flomattress.com work email (not Gmail).' };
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
        error: 'This email is not on the productivity roster. Ask an admin to create your account at /admin.',
      };
    }
    const hash = await sha256(password);
    const up = await postGas({
      action: 'authUpsert',
      mode: 'signup',
      email: e,
      name: String(name).trim(),
      passwordHash: hash,
      role: 'agent',
      dept: PENDING_DEPT,
      canRefund: true,
      canDispatch: true,
    });
    if (up && up.ok && up.user) {
      cacheUser({ ...up.user, photoDataUrl: photoDataUrl || '' }, hash);
      const store = loadStore();
      if (photoDataUrl) {
        store.users[e].photoDataUrl = photoDataUrl;
        saveStore(store);
      }
      setSession(store.users[e]);
      return { ok: true, user: store.users[e], shared: !!up.shared };
    }
    if (up && up.code === 'EXISTS') {
      return { ok: false, error: 'Account already exists. Sign in instead.' };
    }
    // Local fallback if GAS not updated yet
    const store = loadStore();
    if (store.users[e]) return { ok: false, error: 'Account already exists. Sign in instead.' };
    const user = {
      email: e,
      name: String(name).trim(),
      role: 'agent',
      canRefund: true,
      canDispatch: true,
      canViewRefunds: false,
      canViewMoria: false,
      passwordHash: hash,
      photoDataUrl: photoDataUrl || '',
      dept: agent.dept || '',
      createdAt: new Date().toISOString(),
      localOnly: true,
    };
    store.users[e] = user;
    saveStore(store);
    setSession(user);
    return {
      ok: true,
      user,
      shared: false,
      warning: (up && up.message) || 'Account saved on this device only until Apps Script is redeployed.',
    };
  }

  async function signOut() {
    setSession(null);
    return { ok: true };
  }

  async function listUsers() {
    await ensureBoot();
    const store = loadStore();
    const localUsers = Object.values(store.users || {}).map((u) => ({
      ...u,
      email: normalizeEmail(u.email),
    }));

    // 1) Static snapshot (instant on Vercel)
    try {
      const snap = await Promise.race([
        fetch('/data/auth_users.json?t=' + Date.now()).then((r) => r.json()),
        new Promise((resolve) => setTimeout(() => resolve(null), 1200)),
      ]);
      const arr = (snap && (snap.users || snap)) || null;
      const list = Array.isArray(arr) ? arr : (arr && typeof arr === 'object' ? Object.values(arr) : null);
      if (list && list.length) {
        list.forEach((u) => {
          const e = normalizeEmail(u.email);
          if (!e) return;
          const prev = store.users[e] || {};
          store.users[e] = {
            ...prev,
            ...u,
            email: e,
            passwordHash: prev.passwordHash || '',
            photoDataUrl: prev.photoDataUrl || u.photoDataUrl || '',
          };
        });
        saveStore(store);
        // background GAS refresh — do not block UI
        adminCreds().then((creds) => {
          if (!creds) return;
          Promise.race([
            postGas({ action: 'authList', ...creds }),
            new Promise((r) => setTimeout(() => r(null), 5000)),
          ]).then((remote) => {
            if (!(remote && remote.ok && Array.isArray(remote.users))) return;
            const st = loadStore();
            remote.users.forEach((u) => {
              const e = normalizeEmail(u.email);
              const prev = st.users[e] || {};
              st.users[e] = { ...prev, ...u, email: e, passwordHash: prev.passwordHash || '', photoDataUrl: prev.photoDataUrl || '' };
            });
            saveStore(st);
          }).catch(() => {});
        }).catch(() => {});
        return Object.values(store.users).sort((a, b) => String(a.name || a.email).localeCompare(String(b.name || b.email)));
      }
    } catch (e) {}

    // 2) Local store already has people
    if (localUsers.length) {
      return localUsers.sort((a, b) => String(a.name || a.email).localeCompare(String(b.name || b.email)));
    }

    // 3) GAS last resort (short timeout)
    try {
      const creds = await adminCreds();
      if (creds) {
        const remote = await Promise.race([
          postGas({ action: 'authList', ...creds }),
          new Promise((r) => setTimeout(() => r(null), 4000)),
        ]);
        if (remote && remote.ok && Array.isArray(remote.users)) {
          remote.users.forEach((u) => {
            const e = normalizeEmail(u.email);
            const prev = store.users[e] || {};
            store.users[e] = { ...prev, ...u, email: e, passwordHash: prev.passwordHash || '' };
          });
          saveStore(store);
        }
      }
    } catch (e) {}
    return Object.values(store.users || {}).sort((a, b) => String(a.name || a.email).localeCompare(String(b.name || b.email)));
  }


  async function adminCreateUser(opts) {
    const me = await currentUser();
    if (!me || !isManagerOrAdmin(me)) return { ok: false, error: 'Managers/admins only.' };
    // A manager may make logins, not promote one: an account it creates can
    // never come out holding the refund desk or admin rights it lacks itself.
    const meIsAdmin = String(me.role || '').toLowerCase() === 'admin';
    if (!meIsAdmin) {
      opts = { ...opts, canViewRefunds: false };
      if (String(opts.role || '').toLowerCase() === 'admin') opts.role = 'agent';
    }
    const e = normalizeEmail(opts.email);
    if (!e) return { ok: false, error: 'Email required.' };
    if (!opts.password || String(opts.password).length < 8) {
      return { ok: false, error: 'Password must be at least 8 characters.' };
    }
    const agent = await findAgent(e);
    const hash = await sha256(String(opts.password));
    const creds = await adminCreds();
    const payload = {
      action: 'authUpsert',
      email: e,
      name: (opts.name || (agent && agent.name) || e.split('@')[0]).trim(),
      passwordHash: hash,
      role: (opts.role || 'agent').toLowerCase(),
      canRefund: opts.canRefund !== false,
      canDispatch: opts.canDispatch !== false,
      canViewRefunds: !!opts.canViewRefunds,
      canViewMoria: !!opts.canViewMoria,
      canManageAccounts: !!opts.canManageAccounts,
      canLounge: opts.canLounge !== false,
      lastIssuedPassword: String(opts.password || ''),
      plainPassword: String(opts.password || ''),
      teamId: opts.teamId || '',
      teamName: opts.teamName || '',
      managerEmail: opts.managerEmail || '',
      dept: opts.dept || (agent && agent.dept) || '',
      ...(creds || {}),
    };
    // No approval step here. The account is created by someone signed in with
    // manager or admin rights — that IS the authorisation. The approval gate
    // exists to stop a stranger self-signing up with a colleague's address,
    // and it still covers that path (signUp). Parking manager-created logins
    // in "Pending approval" meant the new person could not sign in at all.
    const up = await postGas(payload);
    if (up && up.ok && up.user) {
      cacheUser({ ...up.user, photoDataUrl: opts.photoDataUrl || '' }, hash);
      // The new person gets their own name, address and password from
      // Anuradha, with CX in copy — nobody has to relay it by hand.
      const mailed = await notifyAccountCreated(
        up.user.email, up.user.name, String(opts.password || ''));
      return {
        ok: true,
        user: up.user,
        shared: true,
        mailed,
        mailWarning: mailed.ok ? '' : (mailed.error || 'welcome mail not sent'),
      };
    }
    // local fallback
    const store = loadStore();
    if (store.users[e]) return { ok: false, error: 'User already exists.' };
    const r = (opts.role || 'agent').toLowerCase();
    const isAdmin = r === 'admin';
    const isManager = r === 'manager';
    store.users[e] = {
      email: e,
      name: (opts.name || (agent && agent.name) || e.split('@')[0]).trim(),
      role: isAdmin ? 'admin' : isManager ? 'manager' : 'agent',
      canRefund: isAdmin || isManager ? true : opts.canRefund !== false,
      canDispatch: isAdmin || isManager ? true : opts.canDispatch !== false,
      // Running a team never implies the refund desk — that stays an explicit
      // grant, otherwise every manager silently became an admin.
      canViewRefunds: isAdmin ? true : !!opts.canViewRefunds,
      canViewMoria: isAdmin || isManager ? true : !!opts.canViewMoria,
      canManageAccounts: isAdmin || isManager ? true : !!opts.canManageAccounts,
      canLounge: isAdmin || isManager ? true : opts.canLounge !== false,
      lastIssuedPassword: String(opts.password || ''),
      teamId: opts.teamId || '',
      teamName: opts.teamName || '',
      managerEmail: normalizeEmail(opts.managerEmail || ''),
      passwordHash: hash,
      photoDataUrl: opts.photoDataUrl || '',
      dept: opts.dept || (agent && agent.dept) || '',
      createdAt: new Date().toISOString(),
      localOnly: true,
    };
    saveStore(store);
    return {
      ok: true,
      user: store.users[e],
      shared: false,
      warning: (up && up.message) || 'Saved locally only — redeploy Apps Script for shared passwords.',
    };
  }

  async function adminUpdateAccess(email, flags) {
    const me = await currentUser();
    if (!me || String(me.role || '').toLowerCase() !== 'admin') {
      return { ok: false, error: 'Admins only.' };
    }
    const e = normalizeEmail(email);
    const store = loadStore();
    const u = store.users[e];
    if (!u) return { ok: false, error: 'User not found.' };
    if (flags.role) u.role = String(flags.role).toLowerCase();
    ['canRefund', 'canDispatch', 'canViewRefunds', 'canViewMoria', 'canManageAccounts', 'canLounge'].forEach((k) => {
      if (flags[k] != null) u[k] = !!flags[k];
    });
    ['teamId', 'teamName', 'managerEmail', 'name', 'dept'].forEach((k) => {
      if (flags[k] != null) u[k] = flags[k];
    });
    if (u.role === 'admin') {
      u.canRefund = u.canDispatch = u.canViewRefunds = u.canViewMoria = u.canManageAccounts = u.canLounge = true;
    } else if (u.role === 'manager') {
      u.canRefund = u.canDispatch = u.canViewMoria = u.canManageAccounts = u.canLounge = true;
    }
    store.users[e] = u;
    saveStore(store);
    // push flags to shared store if admin and we know hash
    const creds = await adminCreds();
    if (creds && u.passwordHash) {
      await postGas({
        action: 'authUpsert',
        email: e,
        name: u.name,
        passwordHash: u.passwordHash,
        role: u.role,
        canRefund: u.canRefund,
        canDispatch: u.canDispatch,
        canViewRefunds: u.canViewRefunds,
        canViewMoria: u.canViewMoria,
        canManageAccounts: u.canManageAccounts,
        canLounge: u.canLounge !== false,
        lastIssuedPassword: u.lastIssuedPassword || '',
        teamId: u.teamId,
        teamName: u.teamName,
        managerEmail: u.managerEmail,
        dept: u.dept,
        ...creds,
      });
      // keep Anduril SQLite in step — sign-in reads it first
      await postAndurilAuth({
        action: 'authUpsert',
        email: e,
        name: u.name,
        passwordHash: u.passwordHash,
        role: u.role,
        canRefund: u.canRefund,
        canDispatch: u.canDispatch,
        canViewRefunds: u.canViewRefunds,
        canViewMoria: u.canViewMoria,
        canManageAccounts: u.canManageAccounts,
        canLounge: u.canLounge !== false,
        lastIssuedPassword: u.lastIssuedPassword || '',
        teamId: u.teamId,
        teamName: u.teamName,
        managerEmail: u.managerEmail,
        dept: u.dept,
        ...creds,
      });
    }
    return { ok: true, user: u };
  }

  async function adminSaveDirectory(rows) {
    const me = await currentUser();
    if (!me || String(me.role || '').toLowerCase() !== 'admin') {
      return { ok: false, error: 'Admins only.' };
    }
    let n = 0;
    for (const row of rows || []) {
      const e = normalizeEmail(row.email);
      if (!e) continue;
      const res = await adminUpdateAccess(e, row);
      if (res.ok) n++;
    }
    return { ok: true, saved: n };
  }

    async function adminDeleteUser(email) {
    return { ok: false, error: 'Account deletion is disabled. Change role or revoke access instead.' };
  }


  async function adminApproveUser(email) {
    const me = await currentUser();
    if (!me || !ACCOUNT_APPROVERS.includes(normalizeEmail(me.email))) {
      return { ok: false, error: 'Only CX can approve new accounts.' };
    }
    const res = await adminUpdateAccess(email, { dept: '', role: 'agent' });
    if (!res.ok) return res;
    return { ok: true };
  }

  async function adminResetPassword(email, newPassword) {
    const me = await currentUser();
    if (!me || !isManagerOrAdmin(me)) return { ok: false, error: 'Managers/admins only.' };
    const e = normalizeEmail(email);
    if (!e) return { ok: false, error: 'Email required.' };
    if (!newPassword || String(newPassword).length < 8) {
      return { ok: false, error: 'Password must be at least 8 characters.' };
    }
    const hash = await sha256(String(newPassword));
    const agent = await findAgent(e);
    const creds = await adminCreds();
    const remote = await postGas({
      action: 'authReset',
      email: e,
      name: (agent && agent.name) || e.split('@')[0],
      passwordHash: hash,
      plainPassword: String(newPassword),
      lastIssuedPassword: String(newPassword),
      role: 'agent',
      dept: (agent && agent.dept) || '',
      canLounge: true,
      ...(creds || {}),
    });

    // Always update local cache so this browser works immediately
    const store = loadStore();
    let u = store.users[e];
    let created = false;
    if (!u) {
      u = {
        email: e,
        name: (agent && agent.name) || e.split('@')[0],
        role: 'agent',
        canRefund: true,
        canDispatch: true,
        canViewRefunds: false,
        canViewMoria: false,
        canManageAccounts: false,
        passwordHash: hash,
        photoDataUrl: '',
        dept: (agent && agent.dept) || '',
        createdAt: new Date().toISOString(),
      };
      created = true;
    } else {
      u.passwordHash = hash;
    }
    u.passwordResetAt = new Date().toISOString();
    u.passwordResetBy = me.email;
    u.lastIssuedPassword = String(newPassword);
    u.canLounge = u.canLounge !== false;
    store.users[e] = u;
    saveStore(store);

    if (remote && remote.ok) {
      return {
        ok: true,
        email: e,
        created: !!remote.created || created,
        shared: true,
        message:
          'Password updated in shared AuthUsers — works on every device after hard-refresh. New password: (see dialog)',
      };
    }
    return {
      ok: true,
      email: e,
      created,
      shared: false,
      message:
        (remote && remote.message
          ? remote.message + ' — '
          : '') +
        'Password saved on THIS browser only. Redeploy Apps Script (AuthUsers) so the same password works everywhere.',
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
    // Password is no longer part of a profile save: it needs the current one
    // as proof, so it has its own call.
    store.users[me.email] = u;
    saveStore(store);
    setSession(u);
    return { ok: true, user: u };
  }

  /** Anduril, but never for longer than a login would wait. */
  async function andurilFirst(payload, ms) {
    return Promise.race([
      postAndurilAuth(payload),
      new Promise((resolve) => setTimeout(
        () => resolve({ ok: false, networkError: true, timeout: true }), ms || 2500)),
    ]);
  }

  /** Change your own password. The current one is the proof; no admin needed. */
  async function changeOwnPassword(currentPassword, newPassword) {
    const me = await currentUser();
    if (!me) return { ok: false, error: 'Not signed in.' };
    if (!currentPassword) return { ok: false, error: 'Enter your current password.' };
    if (!newPassword || String(newPassword).length < 8) {
      return { ok: false, error: 'New password must be at least 8 characters.' };
    }
    if (String(newPassword) === String(currentPassword)) {
      return { ok: false, error: 'New password must be different.' };
    }
    const currentHash = await sha256(String(currentPassword));
    const newHash = await sha256(String(newPassword));
    const payload = {
      action: 'authChangeOwn',
      email: me.email,
      currentHash,
      newHash,
    };
    // Anduril answers in milliseconds on the office network and its "no" is
    // final. Off the LAN the address may hang rather than refuse, so the
    // attempt is bounded before falling through to Apps Script.
    let res = await andurilFirst(payload);
    if (!res || (!res.ok && (res.networkError || !res.message))) {
      res = await postGas(payload);
    }
    if (!res || !res.ok) {
      return { ok: false, error: (res && (res.message || res.error)) || 'Could not change the password.' };
    }
    // The device cache must move with it or this browser keeps the old hash.
    const store = loadStore();
    if (store.users[me.email]) {
      store.users[me.email].passwordHash = newHash;
      saveStore(store);
    }
    return { ok: true, message: res.message || 'Password changed.' };
  }

  /** Forgotten password: Mithril issues a new one and mails it from Anuradha. */
  async function requestPasswordReset(email) {
    const e = normalizeEmail(email);
    if (!e) return { ok: false, error: 'Enter your work email.' };
    let res = await andurilFirst({ action: 'authForgot', email: e });
    if (!res || (!res.ok && (res.networkError || !res.message))) {
      res = await postGas({ action: 'authForgot', email: e });
    }
    if (res && res.ok) {
      return { ok: true, message: res.message || 'If that account exists, a new password is on its way to that inbox from Anuradha.' };
    }
    return { ok: false, error: (res && (res.message || res.error)) || 'Could not reach the reset service.' };
  }

  /** Everyone on the team with last sign-in and how much they raised. */
  async function teamView() {
    const creds = await adminCreds();
    if (!creds) return { ok: false, error: 'Managers and admins only.' };
    const res = await andurilFirst({ action: 'teamView', ...creds }, 12000);
    if (!res || !res.ok) {
      return {
        ok: false,
        error: (res && (res.message || res.error)) ||
          'Could not load the team — the Anduril server has to be reachable.',
      };
    }
    return res;
  }

  /** Put an account on your team (or an admin moves it to another manager). */
  async function claimMember(email, managerEmail) {
    const creds = await adminCreds();
    if (!creds) return { ok: false, error: 'Managers and admins only.' };
    const res = await andurilFirst({
      action: 'teamClaim',
      email,
      managerEmail: managerEmail || '',
      ...creds,
    }, 12000);
    if (!res || !res.ok) {
      return { ok: false, error: (res && (res.message || res.error)) || 'Could not save.' };
    }
    return res;
  }

  /** Mail the new account its own name, address and password, as Anuradha. */
  async function notifyAccountCreated(email, name, password) {
    const creds = await adminCreds();
    if (!creds) return { ok: false, error: 'Managers and admins only.' };
    let res;
    try {
      res = await andurilFirst({
        action: 'accountCreated', email, name, password, ...creds,
      }, 15000);
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
    if (!res || !res.ok) {
      return { ok: false, error: (res && (res.message || res.detail)) || 'Could not send the mail.' };
    }
    return { ok: true, to: res.to, cc: res.cc };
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
    adminUpdateAccess,
    adminSaveDirectory,
    adminDeleteUser,
    adminResetPassword,
    adminApproveUser,
    isPendingUser,
    PENDING_DEPT,
    updateProfile,
    changeOwnPassword,
    requestPasswordReset,
    teamView,
    claimMember,
    notifyAccountCreated,
    fileToDataUrl,
    getSession,
  };
})(window);
