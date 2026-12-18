// Lightweight online multiplayer via PeerJS data channels.
// Host runs the sim; guest sends inputs and receives state snapshots.

const PEER_CDN = 'https://esm.sh/peerjs@1.5.4';

function roomId(code) {
  return 'deadline-' + String(code || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);
}

function randomCode() {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  let s = '';
  for (let i = 0; i < 5; i++) s += alphabet[(Math.random() * alphabet.length) | 0];
  return s;
}

export class NetPlay {
  constructor() {
    this.role = null; // 'host' | 'guest' | null
    this.code = '';
    this.peer = null;
    this.conn = null;
    this.ready = false;
    this.status = 'idle';
    this.onStatus = null;
    this.onRemoteInput = null;
    this.onState = null;
    this.onPeerEvent = null;
    this._remoteInput = { steer: 0, brake: false, boost: false };
    this._lastSend = 0;
  }

  setStatus(s) {
    this.status = s;
    if (this.onStatus) this.onStatus(s);
  }

  async _loadPeer() {
    if (globalThis.Peer) return globalThis.Peer;
    const mod = await import(/* @vite-ignore */ PEER_CDN);
    return mod.Peer || mod.default || globalThis.Peer;
  }

  async host() {
    this.close();
    this.role = 'host';
    this.code = randomCode();
    this.setStatus('connecting');
    try {
      const Peer = await this._loadPeer();
      this.peer = new Peer(roomId(this.code), { debug: 0 });
      await new Promise((resolve, reject) => {
        this.peer.on('open', resolve);
        this.peer.on('error', reject);
        setTimeout(() => reject(new Error('Peer open timeout')), 12000);
      });
      this.peer.on('connection', (c) => this._bindConn(c, true));
      this.setStatus('waiting'); // show code
      return { ok: true, code: this.code };
    } catch (e) {
      this.setStatus('error');
      return { ok: false, error: String(e.message || e) };
    }
  }

  async join(code) {
    this.close();
    this.role = 'guest';
    this.code = String(code || '').trim().toLowerCase();
    if (this.code.length < 4) return { ok: false, error: 'Enter the host room code.' };
    this.setStatus('connecting');
    try {
      const Peer = await this._loadPeer();
      this.peer = new Peer({ debug: 0 });
      await new Promise((resolve, reject) => {
        this.peer.on('open', resolve);
        this.peer.on('error', reject);
        setTimeout(() => reject(new Error('Peer open timeout')), 12000);
      });
      const c = this.peer.connect(roomId(this.code), { reliable: true });
      await new Promise((resolve, reject) => {
        c.on('open', resolve);
        c.on('error', reject);
        this.peer.on('error', reject);
        setTimeout(() => reject(new Error('Could not reach host — check the code')), 12000);
      });
      this._bindConn(c, false);
      this.setStatus('joined');
      return { ok: true, code: this.code };
    } catch (e) {
      this.setStatus('error');
      return { ok: false, error: String(e.message || e) };
    }
  }

  _bindConn(c, isHost) {
    this.conn = c;
    this.ready = true;
    c.on('data', (msg) => this._onData(msg));
    c.on('close', () => {
      this.ready = false;
      this.setStatus('disconnected');
      if (this.onPeerEvent) this.onPeerEvent('close');
    });
    c.on('error', () => {
      this.ready = false;
      this.setStatus('error');
    });
    if (isHost) this.setStatus('linked');
    if (this.onPeerEvent) this.onPeerEvent('open');
  }

  _onData(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'input' && this.role === 'host') {
      this._remoteInput = {
        steer: Math.max(-1, Math.min(1, Number(msg.steer) || 0)),
        brake: !!msg.brake,
        boost: !!msg.boost,
      };
      if (this.onRemoteInput) this.onRemoteInput(this._remoteInput);
    }
    if (msg.t === 'state' && this.role === 'guest') {
      if (this.onState) this.onState(msg);
    }
    if (msg.t === 'event' && this.onPeerEvent) this.onPeerEvent(msg.e, msg);
  }

  remoteInput() {
    return this._remoteInput;
  }

  sendInput(input) {
    if (this.role !== 'guest' || !this.conn || !this.ready) return;
    const now = performance.now();
    if (now - this._lastSend < 33) return;
    this._lastSend = now;
    try {
      this.conn.send({
        t: 'input',
        steer: input.steer,
        brake: !!input.brake,
        boost: !!input.boost,
      });
    } catch (_) { /* ignore */ }
  }

  sendState(payload) {
    if (this.role !== 'host' || !this.conn || !this.ready) return;
    const now = performance.now();
    if (now - this._lastSend < 50) return;
    this._lastSend = now;
    try {
      this.conn.send({ t: 'state', ...payload });
    } catch (_) { /* ignore */ }
  }

  sendEvent(e, extra = {}) {
    if (!this.conn || !this.ready) return;
    try { this.conn.send({ t: 'event', e, ...extra }); } catch (_) { /* ignore */ }
  }

  close() {
    try { this.conn && this.conn.close(); } catch (_) {}
    try { this.peer && this.peer.destroy(); } catch (_) {}
    this.conn = null;
    this.peer = null;
    this.ready = false;
    this.role = null;
    this.setStatus('idle');
  }
}
