// HUD: rider board, speed/boost, kill feed, sector scan minimap, round screens.
import { ARENA_HALF } from './arena.js';

const cssColor = (hex) => '#' + hex.toString(16).padStart(6, '0');

export class Hud {
  constructor(bikes) {
    this.el = {
      hud: document.getElementById('hud'),
      riders: document.getElementById('riders'),
      speed: document.getElementById('speed'),
      boost: document.getElementById('boost'),
      score: document.getElementById('score'),
      feed: document.getElementById('feed'),
      streak: document.getElementById('streakBanner'),
      center: document.getElementById('centerMsg'),
      announce: document.getElementById('announce'),
      map: document.getElementById('map'),
      menu: document.getElementById('menu'),
      over: document.getElementById('over'),
      overTitle: document.getElementById('overTitle'),
      overKicker: document.getElementById('overKicker'),
      overStats: document.getElementById('overStats'),
      sonicBox: document.getElementById('sonicbox'),
      sonicBar: document.getElementById('sonic'),
      sonicPct: document.getElementById('sonicPct'),
    };
    this.mapCtx = this.el.map.getContext('2d');
    this.rows = [];
    this.pw = {
      shield: document.getElementById('pw-shield'),
      pulse: document.getElementById('pw-pulse'),
      warp: document.getElementById('pw-warp'),
    };
    this.lastSpeed = -1;
    this.lastCenter = null;
    this.lastStreak = '';
    this.centerVisible = false;
    this.buildRiders(bikes);
  }

  buildRiders(bikes) {
    this.el.riders.innerHTML = '';
    this.rows = bikes.map((b) => {
      const row = document.createElement('div');
      row.className = 'rider';
      row.style.color = cssColor(b.color);

      const dot = document.createElement('span');
      dot.className = 'dot';
      const nm = document.createElement('span');
      nm.className = 'nm';
      nm.textContent = b.name;
      const lives = document.createElement('span');
      lives.className = 'lives';
      const pips = [];
      for (let i = 0; i < 3; i++) {
        const p = document.createElement('span');
        p.className = 'life';
        lives.appendChild(p);
        pips.push(p);
      }
      const streak = document.createElement('span');
      streak.className = 'streak';
      const frags = document.createElement('span');
      frags.className = 'frags';
      frags.textContent = '0';

      row.append(dot, nm, lives, streak, frags);
      this.el.riders.appendChild(row);
      return { row, pips, frags, streak };
    });
  }

  show() {
    this.el.hud.classList.add('live');
    this.el.menu.classList.add('hidden');
    this.el.over.classList.add('hidden');
  }

  showOver(win, stats) {
    this.el.over.classList.remove('hidden');
    this.el.overTitle.textContent = win ? 'VICTORY' : 'DERESOLVED';
    this.el.overTitle.className = win ? 'win' : 'lose';
    this.el.overKicker.textContent = win ? 'SECTOR CLEARED' : 'CYCLE TERMINATED';
    this.el.overStats.innerHTML = '';
    for (const s of stats) {
      const wrap = document.createElement('div');
      const b = document.createElement('b');
      b.textContent = s.value;
      wrap.append(b, document.createTextNode(s.label));
      this.el.overStats.appendChild(wrap);
    }
  }

  setCenter(text, visible) {
    if (this.lastCenter !== text) {
      this.el.center.textContent = text;
      this.lastCenter = text;
    }
    if (this.centerVisible !== visible) {
      this.el.center.style.opacity = visible ? '1' : '0';
      this.centerVisible = visible;
    }
  }

  updatePowers(powers) {
    for (const [id, p] of Object.entries(powers)) {
      const el = this.pw[id];
      if (!el) continue;
      const cooling = p.cd > 0;
      el.classList.toggle('ready', !cooling);
      const fill = el.querySelector('i');
      const frac = cooling ? Math.min(1, p.cd / p.max) : 0;
      fill.style.transform = `scaleY(${frac.toFixed(3)})`;
    }
  }

  updateSonic(charge, active, timeLeft) {
    if (!this.el.sonicBar) return;
    const frac = active
      ? Math.max(0, Math.min(1, timeLeft / 5.5))
      : Math.max(0, Math.min(1, charge));
    this.el.sonicBar.style.transform = `scaleX(${frac.toFixed(3)})`;
    if (this.el.sonicBox) {
      this.el.sonicBox.classList.toggle('active', !!active);
      this.el.sonicBox.classList.toggle('ready', !active && frac >= 1);
    }
    const txt = active ? `${Math.max(0, timeLeft).toFixed(1)}s` : `${Math.round(frac * 100)}%`;
    if (this.el.sonicPct && this.el.sonicPct.textContent !== txt) {
      this.el.sonicPct.textContent = txt;
    }
  }

  announce(text, colorHex) {
    const el = this.el.announce;
    el.textContent = text;
    el.style.color = cssColor(colorHex);
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
  }

  feed(text, colorHex) {
    const line = document.createElement('div');
    line.className = 'feedline';
    line.textContent = text;
    line.style.color = cssColor(colorHex);
    this.el.feed.appendChild(line);
    while (this.el.feed.children.length > 5) this.el.feed.firstChild.remove();
    setTimeout(() => line.remove(), 3600);
  }

  clearFeed() {
    this.el.feed.innerHTML = '';
  }

  update(bikes, player, opts) {
    // rider board
    for (let i = 0; i < bikes.length; i++) {
      const b = bikes[i];
      const row = this.rows[i];
      for (let p = 0; p < 3; p++) {
        row.pips[p].className = p < b.lives ? 'life' : 'life gone';
      }
      const fragStr = String(b.frags);
      if (row.frags.textContent !== fragStr) row.frags.textContent = fragStr;
      row.row.classList.toggle('dead', !b.alive && b.eliminated);
      const st = b.streak || 0;
      const stText = st >= 2 ? `x${st}` : '';
      if (row.streak.textContent !== stText) row.streak.textContent = stText;
      row.streak.classList.toggle('on', st >= 2);
      row.streak.classList.toggle('hot', st >= 4);
    }

    // Persistent leader / player kill-streak banner.
    if (this.el.streak) {
      let hot = null;
      for (const b of bikes) {
        if ((b.streak || 0) >= 2 && !b.eliminated && (!hot || b.streak > hot.streak)) hot = b;
      }
      if (hot) {
        const txt = `${hot.name} · ${hot.streak} KILL STREAK — TARGETED`;
        if (this.lastStreak !== txt) {
          this.el.streak.textContent = txt;
          this.el.streak.style.color = cssColor(hot.color);
          this.lastStreak = txt;
        }
        this.el.streak.classList.add('show');
        this.el.streak.classList.toggle('hot', hot.streak >= 4);
      } else if (this.lastStreak !== '') {
        this.lastStreak = '';
        this.el.streak.classList.remove('show', 'hot');
      }
    }

    // speed + boost
    const kmh = Math.round(player.speed * 9);
    if (kmh !== this.lastSpeed) {
      this.lastSpeed = kmh;
      this.el.speed.innerHTML = kmh + '<small>KM/H</small>';
    }
    this.el.boost.style.transform = `scaleX(${player.boostMeter.toFixed(3)})`;
    if (opts && opts.score !== undefined && this.el.score) {
      const s = String(opts.score);
      if (this.el.score.textContent !== s) this.el.score.textContent = s;
    }

    // center countdown
    if (opts && opts.center !== undefined) this.setCenter(opts.center, opts.centerOn);

    this.drawMap(bikes, player);
  }

  drawMap(bikes, player) {
    const ctx = this.mapCtx;
    const S = this.el.map.width;
    const pad = 14;
    const span = S - pad * 2;
    const half = ARENA_HALF;
    const tx = (x) => pad + ((x + half) / (half * 2)) * span;
    const ty = (z) => pad + ((z + half) / (half * 2)) * span;

    ctx.clearRect(0, 0, S, S);
    ctx.fillStyle = 'rgba(4, 10, 20, 0.55)';
    ctx.fillRect(0, 0, S, S);

    ctx.strokeStyle = 'rgba(70, 242, 255, 0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(pad, pad, span, span);

    ctx.strokeStyle = 'rgba(70, 242, 255, 0.08)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 6; i++) {
      const p = pad + (span / 6) * i;
      ctx.beginPath(); ctx.moveTo(p, pad); ctx.lineTo(p, pad + span); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(pad, p); ctx.lineTo(pad + span, p); ctx.stroke();
    }

    for (const b of bikes) {
      const pts = b.trail.points;
      if (pts.length > 1) {
        ctx.strokeStyle = cssColor(b.color);
        ctx.globalAlpha = b.alive ? 0.6 : 0.15;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(tx(pts[0].x), ty(pts[0].z));
        for (let i = 2; i < pts.length; i += 2) ctx.lineTo(tx(pts[i].x), ty(pts[i].z));
        const last = pts[pts.length - 1];
        ctx.lineTo(tx(last.x), ty(last.z));
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }

    for (const b of bikes) {
      if (!b.alive) continue;
      ctx.fillStyle = cssColor(b.color);
      ctx.beginPath();
      ctx.arc(tx(b.pos.x), ty(b.pos.y), b === player ? 7 : 5, 0, Math.PI * 2);
      ctx.fill();
      if (b === player) {
        ctx.strokeStyle = 'rgba(240, 255, 255, 0.95)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(tx(b.pos.x), ty(b.pos.y), 11, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }
}
