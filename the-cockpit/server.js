// The Cockpit — rooster brawl party game server (Express + ws, server-authoritative)
const express = require('express');
const http = require('http');
const path = require('path');
const { WebSocketServer } = require('ws');

const app = express();
app.use(express.static(path.join(__dirname, 'public')));
app.get('/health', (_, res) => res.send('ok'));
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

// ---------- tuning ----------
const TICK = 1 / 30;
const ARENA_R = 9;          // biggest pit radius
const arenaFor = n => n <= 2 ? 6 : n <= 4 ? 7 : n <= 6 ? 8 : 9; // pit grows with the number of roosters
const BODY_R = 0.6;         // rooster radius
const MAX_FIGHTERS = 8;
const SPEED = 6.5;
const GRAV = 22;
// moves: button bit -> stats. zone = where the hit lands relative to the rooster
const MOVES = {
  peck:  { bit: 1,  code: 1, cd: 0.45, wind: 0.09, anim: 0.25, range: 1.7, dmg: 8,  kb: 7, zone: 'front', kind: 'peck', cost: 0 },
  wingL: { bit: 2,  code: 2, cd: 0.55, wind: 0.12, anim: 0.35, range: 1.9, dmg: 7,  kb: 9, zone: 'left',  kind: 'wing', cost: 8 },
  wingR: { bit: 4,  code: 3, cd: 0.55, wind: 0.12, anim: 0.35, range: 1.9, dmg: 7,  kb: 9, zone: 'right', kind: 'wing', cost: 8 },
  // WING button tap: wide sweep across the front and both sides, shoves roosters sideways
  sweep: { bit: 64, code: 2, cd: 0.55, wind: 0.12, anim: 0.4, range: 2.1, dmg: 9, kb: 10, zone: 'sweep', kind: 'wing', cost: 6 },
  kickL: { bit: 8,  code: 4, cd: 0.7,  wind: 0.15, anim: 0.35, range: 1.45, dmg: 11, kb: 10, zone: 'frontL', kind: 'kick', cost: 15 },
  kickR: { bit: 16, code: 5, cd: 0.7,  wind: 0.15, anim: 0.35, range: 1.45, dmg: 11, kb: 10, zone: 'frontR', kind: 'kick', cost: 15 },
};
const AUTO_WING = 64, AUTO_KICK = 128; // one button each: side picked toward the nearest rooster
const DASH = { bit: 32, code: 6, cd: 1.4, time: 0.26, speed: 10, hop: 3, dmg: 13, kb: 10, cost: 35 }; // ~2.6 units of lunge
// defence: hold BLOCK (256) to guard; pressing it right as a hit lands = parry. DODGE (512) = quick sidestep with i-frames
const BLOCK_BIT = 256, DODGE_BIT = 512, SPECIAL_BIT = 1024, SPIN_BIT = 2048, GUST_BIT = 4096;
// WING button hold: wind gust — big push in a cone in front, tiny damage, blows away specials' projectiles
const GUST = { code: 10, cd: 1.6, wind: 0.18, anim: 0.5, range: 4.5, dmg: 4, kb: 16, cost: 25 };
// spin attack: hold PECK
const SPIN = { code: 8, cd: 1.0, wind: 0.12, anim: 0.45, range: 1.9, dmg: 9, kb: 8, cost: 20, dizzy: 0.9 }; // you're dizzy for a bit after spinning
const PECK_LUNGE = 4.5;
// special meter: fills mostly from getting hit (comeback mechanic), a little from landing hits
const EN_MAX = 100, EN_FROM_HIT = 1.35, EN_FROM_DEAL = 0.35;
const SPECIALS = ['tornado', 'fireball', 'thunder', 'feathers', 'chancla'];
// piñata party
const PINATA_TIME = 90, PINATA_HP0 = 160, CANDY_PTS = 3, PINATA_HIT_PTS = 1, PINATA_BREAK_PTS = 10, KO_PTS = 5, RESPAWN_T = 3;
const STAM_MAX = 100, STAM_REGEN = 24, STAM_REGEN_BLOCKING = 6, DODGE_COST = 25;
const BLOCK_DMG = 0.25, BLOCK_KB = 0.3, PARRY_WINDOW = 0.2, PARRY_CD = 0.7, PARRY_STUN = 0.9;
const SPUR_DMG = 16, SPUR_KB = 10;
const HEAT_AT = 60;         // seconds until "¡Calor!" sudden death
const COLORS = ['#e8432b', '#f2c12e', '#2b2b2b', '#f5f1e6', '#3a7bd5', '#8e44ad', '#27ae60', '#d35400'];
const BOT_NAMES = ['El Pollo', 'Chuy', 'Pancho', 'La Bruja', 'Tito', 'Don Kiki', 'Paco', 'El Diablo', 'Lupita', 'Nacho'];

// betting / coins / terrain
const START_CASH = 100, THROW_MS = 220, COIN_T = 0.6, COIN_PUSH = 3, BAILOUT = 10;
const G = 48, GS = 18 / (G - 1);            // heightmap grid over the pit, shared with the client
const BUMP_A = 0.035, BUMP_SIG = 0.55, BUMP_MAX = 1.2;
function addBump(grid, x, z) {
  const rad = BUMP_SIG * 3, j0 = Math.max(0, Math.floor((x - rad + 9) / GS)), j1 = Math.min(G - 1, Math.ceil((x + rad + 9) / GS));
  const i0 = Math.max(0, Math.floor((z - rad + 9) / GS)), i1 = Math.min(G - 1, Math.ceil((z + rad + 9) / GS));
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const dx = -9 + j * GS - x, dz = -9 + i * GS - z;
    const k = i * G + j; grid[k] = Math.min(BUMP_MAX, grid[k] + BUMP_A * Math.exp(-(dx * dx + dz * dz) / (2 * BUMP_SIG * BUMP_SIG)));
  }
}
function groundH(grid, x, z) {
  const fx = (x + 9) / GS, fz = (z + 9) / GS;
  const j = Math.max(0, Math.min(G - 2, Math.floor(fx))), i = Math.max(0, Math.min(G - 2, Math.floor(fz)));
  const tx = Math.max(0, Math.min(1, fx - j)), tz = Math.max(0, Math.min(1, fz - i));
  const a = grid[i * G + j], b = grid[i * G + j + 1], c = grid[(i + 1) * G + j], d = grid[(i + 1) * G + j + 1];
  return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
}

const rooms = new Map();

function code4() {
  let c;
  do { c = String(Math.floor(1000 + Math.random() * 9000)); } while (rooms.has(c));
  return c;
}

function send(ws, msg) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg)); }
function broadcast(room, msg) {
  const s = JSON.stringify(msg);
  for (const p of room.players.values()) if (p.ws && p.ws.readyState === 1) p.ws.send(s);
}

function makeRoom(hostPid) {
  const room = {
    code: code4(), host: hostPid, players: new Map(), // pid -> player
    phase: 'lobby', rounds: 3, round: 0, roosters: [], t: 0, events: [], mode: 'last', proj: [], poops: [], candies: [], pinata: null, nextId: 1,
    koOrder: [], resultsTimer: 0, lastResults: null, botCount: 0,
    grid: new Float32Array(G * G), coins: [], landed: [], bets: new Map(), stakes: new Map(), pool: 0, jackpot: 0,
  };
  rooms.set(room.code, room);
  return room;
}

function lobbyState(room) {
  return {
    t: 'room', code: room.code, host: room.host, phase: room.phase, rounds: room.rounds, round: room.round, mode: room.mode,
    players: [...room.players.values()].map(p => ({
      pid: p.pid, name: p.name, fight: p.fight, bot: !!p.bot, color: p.color, points: p.points, cash: p.bot ? null : p.cash, look: p.look || null,
      online: p.bot || (p.ws && p.ws.readyState === 1),
    })),
    results: room.lastResults,
  };
}
function pushLobby(room) { broadcast(room, lobbyState(room)); }

function nextColor(room) {
  const used = new Set([...room.players.values()].map(p => p.color));
  return COLORS.find(c => !used.has(c)) || COLORS[Math.floor(Math.random() * COLORS.length)];
}

function addPlayer(room, pid, name, ws, bot = false) {
  const fighters = [...room.players.values()].filter(p => p.fight).length;
  const p = {
    pid, name: (name || 'Gallo').slice(0, 14), ws, bot, points: 0, color: nextColor(room), cash: START_CASH, lastThrow: 0,
    // late joiners (mid-match) and overflow watch automatically
    fight: room.phase === 'lobby' && fighters < MAX_FIGHTERS,
    input: { mx: 0, mz: 0, b: 0 },
  };
  room.players.set(pid, p);
  return p;
}

// ---------- match flow ----------
function startRound(room) {
  room.round++;
  room.phase = 'fight';
  room.t = 0; room.koOrder = []; room.events = []; room.heatAcc = 0; room.introT = 3; room.endDelay = undefined;
  room.grid = new Float32Array(G * G); room.coins = []; room.landed = []; room.bets = new Map(); room.stakes = new Map();
  room.pool = room.jackpot; // a pot nobody won carries over
  for (const p of room.players.values()) if (!p.bot && p.cash < 1) { p.cash = BAILOUT; p.bailed = true; } else p.bailed = false;
  const fighters = [...room.players.values()].filter(p => p.fight).slice(0, MAX_FIGHTERS);
  const n = fighters.length;
  room.R = arenaFor(n);
  room.proj = []; room.poops = []; room.candies = []; room.pinata = room.mode === 'pinata' ? newPinata(room, 0) : null; room.pinataCount = 0;
  room.roosters = fighters.map((p, i) => {
    const a = (i / n) * Math.PI * 2;
    const r = room.R * 0.62;
    return {
      pid: p.pid, name: p.name, color: p.color, x: Math.cos(a) * r, z: Math.sin(a) * r, y: 0,
      vx: 0, vz: 0, vy: 0, face: a + Math.PI, hp: 100, alive: true,
      cds: {}, act: 0, actT: 0, wind: 0, pending: null, dashT: 0, dashHit: new Set(), stun: 0, hitThisJump: new Set(),
      stam: STAM_MAX, stamDelay: 0, blocking: false, parryT: 0, dodgeT: 0, iframes: 0,
      en: 0, special: specialOf(p), specT: 0, specTick: 0, specJump: false, lungeT: 0, score: 0, respawnT: 0, slipCd: 0,
      prevB: 0, onGround: true, bot: p.bot ? { t: 0, tx: 0, tz: 0 } : null,
    };
  });
  pushLobby(room);
}

function specialOf(p) {
  const s = p.look && p.look.special;
  return SPECIALS.includes(s) ? s : SPECIALS[Math.abs([...String(p.pid)].reduce((a, c) => a * 31 + c.charCodeAt(0), 7)) % SPECIALS.length];
}
function newPinata(room, n) { const hp = PINATA_HP0 + n * 40; return { x: 0, z: 0, vx: 0, vz: 0, hp, max: hp, alive: true, respawn: 0 }; }

function endRound(room) {
  const pinataMode = room.mode === 'pinata';
  const alive = room.roosters.filter(r => r.alive);
  // placement: last standing = knock-out order (survivor wins); piñata = round score (top scorer wins)
  const order = pinataMode
    ? [...room.roosters].sort((a, b) => a.score - b.score).map(r => r.pid)
    : [...room.koOrder, ...alive.map(r => r.pid)];
  const n = order.length;
  const top = pinataMode ? [...room.roosters].sort((a, b) => b.score - a.score) : null;
  const pinWinner = pinataMode && top.length && (top.length < 2 || top[0].score > top[1].score) ? top[0] : null;
  const placements = [];
  order.forEach((pid, idx) => {
    const outlasted = idx;
    const won = idx === n - 1 && (pinataMode ? !!pinWinner : alive.length === 1);
    const pts = outlasted + (won ? 2 : 0);
    const p = room.players.get(pid), r = room.roosters.find(x => x.pid === pid);
    if (p) p.points += pts;
    placements.push({ pid, name: p ? p.name : '?', color: p ? p.color : '#999', place: n - idx, pts, sc: pinataMode && r ? r.score : undefined });
  });
  placements.sort((a, b) => a.place - b.place);
  const winner = pinataMode ? pinWinner : alive.length === 1 ? alive[0] : null;
  // parimutuel payout: everyone who backed the winner splits the whole pot by stake
  const pot = room.pool, wStake = winner ? (room.stakes.get(winner.pid) || 0) : 0;
  const betList = []; let paid = 0;
  for (const [bpid, m] of room.bets) {
    const p = room.players.get(bpid); if (!p) continue;
    let staked = 0; for (const v of m.values()) staked += v;
    const onW = winner ? (m.get(winner.pid) || 0) : 0;
    const won = wStake > 0 ? Math.floor(pot * onW / wStake) : 0;
    p.cash += won; paid += won;
    betList.push({ pid: bpid, name: p.name, staked, won });
  }
  betList.sort((a, b) => b.won - a.won || b.staked - a.staked);
  const carried = wStake > 0 ? pot - paid : pot;
  room.jackpot = room.round >= room.rounds ? 0 : carried;
  room.lastResults = { round: room.round, of: room.rounds, winner: winner ? winner.name : null, placements, mode: room.mode,
    bets: { pot, carried: wStake > 0 ? 0 : carried, odds: wStake > 0 ? +(pot / wStake).toFixed(1) : null, list: betList } };
  room.phase = room.round >= room.rounds ? 'final' : 'results';
  room.resultsTimer = 7;
  pushLobby(room);
}

function backToLobby(room) {
  room.phase = 'lobby'; room.round = 0; room.roosters = []; room.lastResults = null; room.jackpot = 0;
  for (const p of room.players.values()) p.points = 0;
  pushLobby(room);
}

// ---------- simulation ----------
function botThink(room, r, dt) {
  const b = r.bot; b.t -= dt;
  const foes = room.roosters.filter(o => o.alive && o !== r);
  if (!foes.length) { r.inp = { mx: 0, mz: 0, b: 0 }; return; }
  let tgt = foes[0], best = 1e9;
  for (const o of foes) { const d = Math.hypot(o.x - r.x, o.z - r.z); if (d < best) { best = d; tgt = o; } }
  let mx = tgt.x - r.x, mz = tgt.z - r.z; const d = Math.hypot(mx, mz) || 1;
  mx /= d; mz /= d;
  if (b.t <= 0) { b.t = 0.4 + Math.random() * 0.8; b.wob = (Math.random() - 0.5) * 1.4; }
  const c = Math.cos(b.wob), s = Math.sin(b.wob);
  const wx = mx * c - mz * s, wz = mx * s + mz * c;
  // defence: sometimes guard or sidestep when the target winds up an attack
  if (b.guard > 0) b.guard -= dt;
  if (tgt.act && d < 2.2 && Math.random() < 0.06) { if (Math.random() < 0.6) b.guard = 0.5; else b.dodge = 1; }
  if (b.guard > 0) { r.inp = { mx: 0, mz: 0, b: BLOCK_BIT }; return; }
  if (b.dodge) { b.dodge = 0; r.inp = { mx: -wz, mz: wx, b: DODGE_BIT }; return; }
  if (r.en >= EN_MAX && d < 4 && Math.random() < 0.05) { r.inp = { mx: wx, mz: wz, b: SPECIAL_BIT }; return; }
  if (d < 1.6 && Math.random() < 0.02) { r.inp = { mx: 0, mz: 0, b: SPIN_BIT }; return; }
  if (d < 3.5 && Math.random() < 0.008) { r.inp = { mx: wx, mz: wz, b: GUST_BIT }; return; }
  // piñata mode: go hit the piñata or grab candy when nobody is close
  if (room.mode === 'pinata' && d > 2.5) {
    let gx = null, gz = null, gd = 1e9;
    for (const c of room.candies) { const cd = Math.hypot(c.x - r.x, c.z - r.z); if (cd < gd) { gd = cd; gx = c.x; gz = c.z; } }
    if (gx === null && room.pinata && room.pinata.alive) { gx = room.pinata.x; gz = room.pinata.z; gd = Math.hypot(gx - r.x, gz - r.z); }
    if (gx !== null) { const l = gd || 1; r.inp = { mx: (gx - r.x) / l, mz: (gz - r.z) / l, b: gd < 1.6 && Math.random() < 0.2 ? 1 : 0 }; return; }
  }
  r.inp = {
    mx: d < 1.2 ? wx * 0.2 : wx, mz: d < 1.2 ? wz * 0.2 : wz,
    b: d < 1.8 && Math.random() < 0.16 ? [1, 2, 4, 8, 16][Math.floor(Math.random() * 5)]
      : d > 2.2 && d < 5 && Math.random() < 0.02 ? DASH.bit : 0,
  };
}

function hurt(room, victim, dmg, fromX, fromZ, kb, attacker, kind) {
  if (!victim.alive) return;
  let blocked = false;
  if (attacker) {
    if (victim.iframes > 0) { room.events.push({ k: 'miss', x: victim.x, y: victim.y + 1, z: victim.z, v: victim.pid }); return; }
    if (victim.parryT > 0) { // perfect timing: no damage, attacker is stunned and shoved back
      victim.parryT = 0;
      attacker.stun = PARRY_STUN; attacker.pending = null; attacker.dashT = 0;
      const ax = attacker.x - victim.x, az = attacker.z - victim.z, ad = Math.hypot(ax, az) || 1;
      attacker.vx = ax / ad * 7; attacker.vz = az / ad * 7;
      victim.stam = Math.min(STAM_MAX, victim.stam + 20);
      room.events.push({ k: 'parry', x: victim.x, y: victim.y + 1, z: victim.z, v: victim.pid, a: attacker.pid });
      return;
    }
    if (victim.blocking) {
      victim.stam -= dmg * 1.4; victim.stamDelay = 0.6;
      if (victim.stam <= 0) { // guard broken
        victim.stam = 0; victim.blocking = false; victim.stun = 0.7;
        room.events.push({ k: 'guardbreak', x: victim.x, y: victim.y + 1.3, z: victim.z, v: victim.pid });
      } else { dmg = Math.ceil(dmg * BLOCK_DMG); kb *= BLOCK_KB; blocked = true; }
    }
  }
  victim.hp = Math.max(0, victim.hp - dmg);
  if (kind !== 'heat') victim.en = Math.min(EN_MAX, victim.en + dmg * (blocked ? EN_FROM_HIT * 0.5 : EN_FROM_HIT));
  if (attacker) attacker.en = Math.min(EN_MAX, attacker.en + dmg * EN_FROM_DEAL);
  let dx = victim.x - fromX, dz = victim.z - fromZ; const d = Math.hypot(dx, dz) || 1;
  victim.vx += (dx / d) * kb; victim.vz += (dz / d) * kb;
  if (victim.onGround) victim.vy = Math.max(victim.vy, kb * 0.35);
  if (!blocked) victim.stun = Math.max(victim.stun, 0.22);
  room.events.push({ k: kind, x: victim.x, y: victim.y + 1, z: victim.z, d: dmg, v: victim.pid, a: attacker ? attacker.pid : null, bl: blocked ? 1 : 0 });
  if (victim.hp <= 0) ko(room, victim, attacker);
}

function ko(room, r, by) {
  r.alive = false;
  if (room.mode === 'pinata') { r.respawnT = RESPAWN_T; if (by) by.score += KO_PTS; }
  room.koOrder.push(r.pid);
  room.events.push({ k: 'ko', x: r.x, y: r.y + 0.8, z: r.z, v: r.pid, n: r.name, by: by ? by.name : null, c: r.color });
}

function hitPinata(room, attacker, dmg, kb, fromX, fromZ) {
  const P = room.pinata; if (!P || !P.alive) return;
  P.hp -= dmg; attacker.score += PINATA_HIT_PTS;
  const dx = P.x - fromX, dz = P.z - fromZ, d = Math.hypot(dx, dz) || 1; P.vx += dx / d * kb * 0.5; P.vz += dz / d * kb * 0.5;
  room.events.push({ k: 'phit', x: P.x, y: 2.2, z: P.z, d: dmg, a: attacker.pid });
  if (P.hp <= 0) { // ¡se rompió! candy everywhere
    P.alive = false; P.respawn = 5; attacker.score += PINATA_BREAK_PTS; room.pinataCount++;
    const lim = room.R - 1;
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2, rr = 1 + Math.random() * 3.5;
      let cx = P.x + Math.cos(a) * rr, cz = P.z + Math.sin(a) * rr; const cl = Math.hypot(cx, cz); if (cl > lim) { cx *= lim / cl; cz *= lim / cl; }
      room.candies.push({ id: room.nextId++, x: +cx.toFixed(2), z: +cz.toFixed(2), c: i % 5 });
    }
    room.events.push({ k: 'pbreak', x: P.x, y: 2.2, z: P.z, a: attacker.pid, n: attacker.name });
  }
}
// does this attack reach the piñata? (it hangs at chest height in the middle of the pit)
function pinataInReach(room, r, range, zoneFn) {
  const P = room.pinata; if (!P || !P.alive) return false;
  const dx = P.x - r.x, dz = P.z - r.z, d = Math.hypot(dx, dz);
  return d < range + 0.5 && (!zoneFn || zoneFn(dx, dz, d));
}
function areaHit(room, r, radius, dmgAt, kb, kind) {
  for (const o of room.roosters) {
    if (o === r || !o.alive) continue;
    const d = Math.hypot(o.x - r.x, o.z - r.z);
    if (d < radius && Math.abs(o.y - r.y) < 1.6) hurt(room, o, Math.round(dmgAt(d)), r.x, r.z, kb, r, kind);
  }
  if (pinataInReach(room, r, radius)) hitPinata(room, r, Math.round(dmgAt(Math.hypot(room.pinata.x - r.x, room.pinata.z - r.z))), kb, r.x, r.z);
}
function startSpecial(room, r) {
  r.en = 0; r.act = 7; r.actT = 0.6;
  const fx = Math.cos(r.face), fz = Math.sin(r.face);
  room.events.push({ k: 'special', v: r.pid, s: r.special, x: r.x, z: r.z });
  if (r.special === 'tornado') { r.specT = 1.4; r.specTick = 0; r.actT = 1.4; }
  else if (r.special === 'fireball') { room.proj.push({ id: room.nextId++, x: r.x + fx * 0.8, z: r.z + fz * 0.8, vx: fx * 13, vz: fz * 13, life: 1.3, dmg: 22, kb: 12, owner: r.pid, kind: 'fire', rad: 0.9 }); }
  else if (r.special === 'feathers') {
    for (let i = -2; i <= 2; i++) { const a = r.face + i * 0.28; room.proj.push({ id: room.nextId++, x: r.x + Math.cos(a) * 0.7, z: r.z + Math.sin(a) * 0.7, vx: Math.cos(a) * 16, vz: Math.sin(a) * 16, life: 0.75, dmg: 8, kb: 6, owner: r.pid, kind: 'feather', rad: 0.7 }); }
  } else if (r.special === 'thunder') { r.vy = 9; r.specJump = true; r.actT = 1.2; }
  else if (r.special === 'chancla') { // a giant sandal drops where the nearest rooster is standing — move!
    let tgt = null, best = 1e9;
    for (const o of room.roosters) if (o !== r && o.alive) { const d = Math.hypot(o.x - r.x, o.z - r.z); if (d < best) { best = d; tgt = o; } }
    const tx = tgt ? tgt.x : r.x + fx * 3, tz = tgt ? tgt.z : r.z + fz * 3;
    room.proj.push({ id: room.nextId++, x: tx, z: tz, vx: 0, vz: 0, life: 0.8, dmg: 26, kb: 9, owner: r.pid, kind: 'chancla', rad: 1.5, delayed: true });
  }
  for (const pj of room.proj) if (!pj.sent) { pj.sent = true; room.events.push({ k: 'proj', id: pj.id, x: pj.x, z: pj.z, vx: pj.vx, vz: pj.vz, life: pj.life, kind: pj.kind }); }
}

function step(room, dt) {
  if (room.phase === 'results' || room.phase === 'final') {
    room.resultsTimer -= dt;
    if (room.phase === 'results' && room.resultsTimer <= 0) startRound(room);
    return;
  }
  if (room.phase !== 'fight') return;
  if (room.introT > 0) { room.introT -= dt; return; }
  room.t += dt;

  const rs = room.roosters;
  for (const r of rs) {
    if (!r.alive && room.mode === 'pinata' && r.respawnT > 0) { // piñata party: knocked-out roosters come back
      r.respawnT -= dt;
      if (r.respawnT <= 0) {
        const a = Math.random() * Math.PI * 2; Object.assign(r, { x: Math.cos(a) * room.R * 0.7, z: Math.sin(a) * room.R * 0.7, y: 0, vx: 0, vz: 0, vy: 0, hp: 100, alive: true, stun: 0, stam: STAM_MAX, iframes: 1.2, face: a + Math.PI });
        room.events.push({ k: 'respawn', v: r.pid, x: r.x, z: r.z });
      }
    }
    if (!r.alive) continue;
    if (r.bot) botThink(room, r, dt);
    else { const p = room.players.get(r.pid); r.inp = p ? p.input : { mx: 0, mz: 0, b: 0 }; }
    const inp = r.inp;
    for (const k in r.cds) r.cds[k] -= dt;
    r.stun -= dt; r.actT -= dt; if (r.actT <= 0) r.act = 0; r.lungeT -= dt; r.slipCd -= dt;
    // dizzy after a spin: wobbly, slow, can't attack or block until it wears off
    if (r.dizzyWait > 0) r.dizzyWait -= dt;
    else if (r.dizzyT > 0) { r.dizzyT -= dt; r.stun = Math.max(r.stun, 0.05); }
    r.parryT -= dt; r.iframes -= dt; r.dodgeT -= dt;
    const held = inp.b | 0;
    r.blocking = !!(held & BLOCK_BIT) && r.stun <= 0 && r.actT <= 0 && r.dashT <= 0 && r.dodgeT <= 0 && r.stam > 0;
    if (r.stamDelay > 0) r.stamDelay -= dt;
    else r.stam = Math.min(STAM_MAX, r.stam + (r.blocking ? STAM_REGEN_BLOCKING : STAM_REGEN) * dt);
    const gH = groundH(room.grid, r.x, r.z);
    const onGround = r.y <= gH + 0.02; r.onGround = onGround;

    // movement
    let mx = +inp.mx || 0, mz = +inp.mz || 0; const ml = Math.hypot(mx, mz);
    if (ml > 1) { mx /= ml; mz /= ml; }
    const ctrl = r.stun > 0 ? 0.15 : (onGround ? 1 : 0.35);
    const tx = mx * SPEED, tz = mz * SPEED;
    const k = Math.min(1, dt * 10 * ctrl);
    const slow = r.blocking ? 0.15 : 1;
    if (r.dashT <= 0 && r.dodgeT <= 0 && r.lungeT <= 0) { r.vx += (tx * slow - r.vx) * k; r.vz += (tz * slow - r.vz) * k; }
    if (ml > 0.15 && r.stun <= 0 && r.dashT <= 0 && r.dodgeT <= 0) {
      const want = Math.atan2(mz, mx);
      let dA = want - r.face; while (dA > Math.PI) dA -= 2 * Math.PI; while (dA < -Math.PI) dA += 2 * Math.PI;
      r.face += dA * Math.min(1, dt * 14);
    }

    // attacks (edge-triggered buttons, one move at a time)
    const b = inp.b | 0; let pressed = b & ~r.prevB; r.prevB = b;
    if (pressed & (AUTO_WING | AUTO_KICK)) {
      let near = null, nd = 1e9;
      for (const o of rs) if (o !== r && o.alive) { const d = Math.hypot(o.x - r.x, o.z - r.z); if (d < nd) { nd = d; near = o; } }
      const left = near ? (near.x - r.x) * Math.sin(r.face) + (near.z - r.z) * -Math.cos(r.face) >= 0 : true;
      if (pressed & AUTO_KICK) pressed |= left ? MOVES.kickL.bit : MOVES.kickR.bit;
    }
    // parry window opens on a fresh block press
    if (pressed & BLOCK_BIT && !(r.cds.parry > 0) && r.stun <= 0) { r.parryT = PARRY_WINDOW; r.cds.parry = PARRY_CD; }
    // dodge: quick burst in the stick direction (or backwards), briefly untouchable
    if (pressed & DODGE_BIT && !(r.cds.dodge > 0) && r.stun <= 0 && r.stam >= DODGE_COST && r.dashT <= 0) {
      let dx = mx, dz = mz; if (Math.hypot(dx, dz) < 0.2) { dx = -Math.cos(r.face); dz = -Math.sin(r.face); }
      const dl = Math.hypot(dx, dz) || 1;
      r.vx = dx / dl * 13; r.vz = dz / dl * 13; r.dodgeT = 0.2; r.iframes = 0.28; r.cds.dodge = 0.55;
      r.stam -= DODGE_COST; r.stamDelay = 0.6; r.pending = null; r.act = 0; r.actT = 0;
      room.events.push({ k: 'dodge', x: r.x, y: r.y, z: r.z, v: r.pid });
    }
    pressed &= ~(BLOCK_BIT | DODGE_BIT);
    if (pressed & SPECIAL_BIT && r.en >= EN_MAX && r.stun <= 0 && r.dodgeT <= 0) { startSpecial(room, r); pressed = 0; }
    if (pressed & SPIN_BIT && !(r.cds.spin > 0) && r.stun <= 0 && r.actT <= 0 && !r.blocking && r.stam >= SPIN.cost) {
      r.cds.spin = SPIN.cd; r.stam -= SPIN.cost; r.stamDelay = 0.6; r.act = SPIN.code; r.actT = SPIN.anim; r.wind = SPIN.wind; r.pending = { ...SPIN, spin: true }; pressed = 0;
    }
    if (pressed & GUST_BIT && !(r.cds.gust > 0) && r.stun <= 0 && r.actT <= 0 && !r.blocking && r.stam >= GUST.cost) {
      r.cds.gust = GUST.cd; r.stam -= GUST.cost; r.stamDelay = 0.6; r.act = GUST.code; r.actT = GUST.anim; r.wind = GUST.wind; r.pending = { ...GUST, gust: true }; pressed = 0;
    }
    pressed &= ~(SPECIAL_BIT | SPIN_BIT | GUST_BIT);
    if (pressed && r.stun <= 0 && r.actT <= 0 && !r.blocking && r.dodgeT <= 0) {
      if (pressed & DASH.bit && !(r.cds.dash > 0) && r.stam >= DASH.cost) {
        r.stam -= DASH.cost; r.stamDelay = 0.6;
        // wing-propelled lunge, claws out
        r.cds.dash = DASH.cd; r.act = DASH.code; r.actT = DASH.time + 0.1; r.dashT = DASH.time; r.dashHit.clear(); r.hitThisJump.clear();
        r.vx = Math.cos(r.face) * DASH.speed; r.vz = Math.sin(r.face) * DASH.speed; if (onGround) r.vy = DASH.hop;
      } else {
        for (const [name, mv] of Object.entries(MOVES)) {
          if (!(pressed & mv.bit) || r.cds[name] > 0 || r.stam < mv.cost) continue;
          if (mv.cost) { r.stam -= mv.cost; r.stamDelay = 0.6; }
          r.cds[name] = mv.cd; r.act = mv.code; r.actT = mv.anim; r.wind = mv.wind; r.pending = mv;
          if (name === 'peck') { r.vx += Math.cos(r.face) * PECK_LUNGE; r.vz += Math.sin(r.face) * PECK_LUNGE; r.lungeT = 0.12; } // tiny lunge
          break;
        }
      }
    }
    if (r.pending) {
      r.wind -= dt;
      if (r.wind <= 0) {
        const mv = r.pending; r.pending = null;
        if (mv.spin) { areaHit(room, r, mv.range, () => mv.dmg, mv.kb, 'spin'); r.dizzyWait = mv.anim - mv.wind; r.dizzyT = mv.dizzy; }
        else if (mv.gust) {
          const fx = Math.cos(r.face), fz = Math.sin(r.face), lx = Math.sin(r.face), lz = -Math.cos(r.face);
          const inCone = (dx, dz) => { const fwd = dx * fx + dz * fz, side = dx * lx + dz * lz; return fwd > 0 && Math.abs(side) < fwd * 0.9 + 0.6; };
          for (const o of rs) {
            if (o === r || !o.alive) continue;
            const dx = o.x - r.x, dz = o.z - r.z, d = Math.hypot(dx, dz);
            if (d < mv.range && inCone(dx, dz)) hurt(room, o, mv.dmg, r.x, r.z, mv.kb * (1 - d / mv.range * 0.4), r, 'gust');
          }
          for (let i = room.proj.length - 1; i >= 0; i--) { // blow away incoming fireballs / feathers
            const pj = room.proj[i]; if (pj.owner === r.pid || pj.delayed) continue;
            const dx = pj.x - r.x, dz = pj.z - r.z;
            if (Math.hypot(dx, dz) < mv.range && inCone(dx, dz)) { room.proj.splice(i, 1); room.events.push({ k: 'pend', id: pj.id, boom: 0, x: pj.x, z: pj.z, kind: pj.kind }); }
          }
          const P = room.pinata; if (P && P.alive && Math.hypot(P.x - r.x, P.z - r.z) < mv.range && inCone(P.x - r.x, P.z - r.z)) { P.vx += fx * 8; P.vz += fz * 8; }
          room.events.push({ k: 'gust', v: r.pid, x: r.x, z: r.z, f: +r.face.toFixed(2) });
        }
        else {
        if (mv.zone === 'sweep') r.act = Math.random() < 0.5 ? 2 : 3; // swing one wing or the other
        const fx = Math.cos(r.face), fz = Math.sin(r.face), lx = Math.sin(r.face), lz = -Math.cos(r.face);
        for (const o of rs) {
          if (o === r || !o.alive) continue;
          const dx = o.x - r.x, dz = o.z - r.z, d = Math.hypot(dx, dz);
          if (d > mv.range || Math.abs(o.y - r.y) > 1.2) continue;
          const fwd = dx * fx + dz * fz, side = dx * lx + dz * lz; // side > 0 = rooster's left
          const inZone = mv.zone === 'sweep' ? fwd > -0.5
            : mv.zone === 'front' ? fwd > 0 && Math.abs(side) < fwd * 1.3 + 0.2
            : mv.zone === 'left' ? side > 0.1 && fwd > -0.9
            : mv.zone === 'right' ? side < -0.1 && fwd > -0.9
            : mv.zone === 'frontL' ? fwd > 0 && side > -0.45
            : fwd > 0 && side < 0.45;
          if (!inZone) continue;
          // wing slashes knock sideways, everything else knocks away
          let kx = dx / (d || 1), kz = dz / (d || 1);
          if (mv.zone === 'left') { kx = lx * 0.8 + kx * 0.4; kz = lz * 0.8 + kz * 0.4; }
          if (mv.zone === 'right') { kx = -lx * 0.8 + kx * 0.4; kz = -lz * 0.8 + kz * 0.4; }
          if (mv.zone === 'sweep') { const sg = side >= 0 ? 1 : -1; kx = lx * sg * 0.8 + kx * 0.5; kz = lz * sg * 0.8 + kz * 0.5; }
          hurt(room, o, mv.dmg, o.x - kx, o.z - kz, mv.kb, r, mv.kind);
        }
        if (pinataInReach(room, r, mv.range, (dx, dz) => dx * fx + dz * fz > -0.3)) hitPinata(room, r, mv.dmg, mv.kb, r.x, r.z);
        }
      }
    }
    // tornado special: spinning hits around you while you keep moving
    if (r.specT > 0) {
      r.specT -= dt; r.specTick -= dt; r.act = 7;
      if (r.specTick <= 0) { r.specTick = 0.28; areaHit(room, r, 2.3, () => 7, 6, 'spec'); }
    }
    if (r.dashT > 0) {
      r.dashT -= dt;
      for (const o of rs) {
        if (o === r || !o.alive || r.dashHit.has(o.pid)) continue;
        if (Math.hypot(o.x - r.x, o.z - r.z) < 1.35 && Math.abs(o.y - r.y) < 1.2) {
          r.dashHit.add(o.pid);
          hurt(room, o, DASH.dmg, o.x - Math.cos(r.face), o.z - Math.sin(r.face), DASH.kb, r, 'claw');
          r.vx *= 0.35; r.vz *= 0.35; // slows down on impact
        }
      }
      if (!r.dashHit.has('pinata') && pinataInReach(room, r, 0.9)) { r.dashHit.add('pinata'); hitPinata(room, r, DASH.dmg, DASH.kb, r.x, r.z); }
    }

    // integrate
    r.vy -= GRAV * dt;
    r.x += r.vx * dt; r.z += r.vz * dt; r.y += r.vy * dt;
    const g2 = groundH(room.grid, r.x, r.z);
    if (r.y < g2) {
      r.y = g2; if (r.vy < 0) r.vy = 0;
      if (r.specJump && r.actT < 1.0) { // thunder stomp lands: shockwave
        r.specJump = false;
        areaHit(room, r, 4, d => 8 + 16 * (1 - d / 4), 12, 'spec');
        room.events.push({ k: 'shock', x: r.x, z: r.z, v: r.pid });
      }
    }
    if (onGround) { // coin hills: slide downhill, climbing is slower
      const gx = (groundH(room.grid, r.x + 0.25, r.z) - groundH(room.grid, r.x - 0.25, r.z)) / 0.5;
      const gz = (groundH(room.grid, r.x, r.z + 0.25) - groundH(room.grid, r.x, r.z - 0.25)) / 0.5;
      r.vx -= gx * 14 * dt; r.vz -= gz * 14 * dt;
    }
    if (onGround && r.stun <= 0 && ml < 0.1 && r.dashT <= 0 && r.dodgeT <= 0) { r.vx *= 0.8; r.vz *= 0.8; }

    // pit wall
    const dc = Math.hypot(r.x, r.z), lim = (room.R || ARENA_R) - BODY_R;
    if (dc > lim) {
      const nx = r.x / dc, nz = r.z / dc;
      r.x = nx * lim; r.z = nz * lim;
      const vn = r.vx * nx + r.vz * nz;
      if (vn > 0) {
        if (vn > 9 && r.dashT <= 0) hurt(room, r, Math.round((vn - 9) * 2), r.x + nx, r.z + nz, 0, null, 'wall');
        r.vx -= 1.6 * vn * nx; r.vz -= 1.6 * vn * nz;
      }
    }
  }

  // projectiles from specials
  for (let i = room.proj.length - 1; i >= 0; i--) {
    const pj = room.proj[i]; pj.life -= dt;
    const owner = rs.find(o => o.pid === pj.owner);
    if (pj.delayed) { // chancla drops at the end
      if (pj.life <= 0) {
        room.proj.splice(i, 1); room.events.push({ k: 'pend', id: pj.id, boom: 1, x: pj.x, z: pj.z, kind: pj.kind });
        if (owner) { for (const o of rs) if (o !== owner && o.alive && Math.hypot(o.x - pj.x, o.z - pj.z) < pj.rad) hurt(room, o, pj.dmg, pj.x, pj.z, pj.kb, owner, 'spec');
          const P = room.pinata; if (P && P.alive && Math.hypot(P.x - pj.x, P.z - pj.z) < pj.rad + 0.5) hitPinata(room, owner, pj.dmg, pj.kb, pj.x, pj.z); }
      }
      continue;
    }
    pj.x += pj.vx * dt; pj.z += pj.vz * dt;
    let hit = false;
    if (owner) for (const o of rs) {
      if (o === owner || !o.alive || Math.hypot(o.x - pj.x, o.z - pj.z) > pj.rad) continue;
      hurt(room, o, pj.dmg, pj.x - pj.vx, pj.z - pj.vz, pj.kb, owner, 'spec'); hit = true; break;
    }
    const P = room.pinata;
    if (!hit && owner && P && P.alive && Math.hypot(P.x - pj.x, P.z - pj.z) < pj.rad + 0.5) { hitPinata(room, owner, pj.dmg, pj.kb, pj.x - pj.vx, pj.z - pj.vz); hit = true; }
    if (hit || pj.life <= 0 || Math.hypot(pj.x, pj.z) > room.R) { room.proj.splice(i, 1); room.events.push({ k: 'pend', id: pj.id, boom: hit ? 1 : 0, x: pj.x, z: pj.z, kind: pj.kind }); }
  }
  // poop: step in it and you slip
  for (let i = room.poops.length - 1; i >= 0; i--) {
    const pp = room.poops[i]; pp.t -= dt; if (pp.t <= 0) { room.poops.splice(i, 1); continue; }
    if (pp.arm > 0) { pp.arm -= dt; continue; }
    for (const r of rs) {
      if (!r.alive || !r.onGround || r.slipCd > 0 || Math.hypot(r.x - pp.x, r.z - pp.z) > 0.6) continue;
      const a = Math.random() * Math.PI * 2; r.vx = Math.cos(a) * 7; r.vz = Math.sin(a) * 7; r.vy = 3; r.stun = 0.7; r.slipCd = 1.5;
      room.events.push({ k: 'slip', v: r.pid, x: r.x, y: r.y + 1, z: r.z }); room.poops.splice(i, 1); break;
    }
  }
  // piñata swings back to the middle; candy gets picked up
  if (room.pinata) {
    const P = room.pinata;
    if (P.alive) { P.vx += -P.x * 6 * dt; P.vz += -P.z * 6 * dt; P.vx *= 1 - dt * 1.5; P.vz *= 1 - dt * 1.5; P.x += P.vx * dt; P.z += P.vz * dt; }
    else { P.respawn -= dt; if (P.respawn <= 0) { room.pinata = newPinata(room, room.pinataCount); room.events.push({ k: 'pnew' }); } }
    for (let i = room.candies.length - 1; i >= 0; i--) {
      const c = room.candies[i];
      const r = rs.find(o => o.alive && Math.hypot(o.x - c.x, o.z - c.z) < 0.8);
      if (r) { r.score += CANDY_PTS; room.candies.splice(i, 1); room.events.push({ k: 'candy', v: r.pid, id: c.id, x: c.x, z: c.z }); }
    }
  }

  // thrown coins: land, push roosters a little (no damage), pile up into bumps
  for (let i = room.coins.length - 1; i >= 0; i--) {
    const c = room.coins[i]; c.t += dt;
    if (c.t < COIN_T) continue;
    room.coins.splice(i, 1);
    addBump(room.grid, c.tx, c.tz); room.landed.push([+c.tx.toFixed(2), +c.tz.toFixed(2)]);
    for (const r of rs) {
      if (!r.alive) continue;
      if (Math.hypot(r.x - c.tx, r.z - c.tz) < 1.0 && r.y - groundH(room.grid, r.x, r.z) < 1.4) {
        r.vx += c.dx * COIN_PUSH; r.vz += c.dz * COIN_PUSH; if (r.onGround) r.vy = Math.max(r.vy, 2.5);
        room.events.push({ k: 'bonk', v: r.pid, x: r.x, y: r.y + 1.4, z: r.z });
      }
    }
  }

  // spur kicks (falling onto someone) + body collisions
  for (let i = 0; i < rs.length; i++) {
    const a = rs[i]; if (!a.alive) continue;
    for (let j = i + 1; j < rs.length; j++) {
      const b = rs[j]; if (!b.alive) continue;
      const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || 0.001;
      if (d < BODY_R * 2.1) {
        for (const [top, bot] of [[a, b], [b, a]]) {
          if (top.vy < -1 && top.y > bot.y + 0.35 && !top.hitThisJump.has(bot.pid)) {
            top.hitThisJump.add(bot.pid);
            hurt(room, bot, SPUR_DMG, top.x, top.z, SPUR_KB, top, 'spur');
            top.vy = 6;
          }
        }
        if (Math.abs(a.y - b.y) < 0.8 && d < BODY_R * 2) {
          const push = (BODY_R * 2 - d) / 2, nx = dx / d, nz = dz / d;
          a.x -= nx * push; a.z -= nz * push; b.x += nx * push; b.z += nz * push;
        }
      }
    }
  }

  // ¡Calor! sudden death — the desert sun cooks everyone slowly
  if (room.mode !== 'pinata' && room.t > HEAT_AT) {
    room.heatAcc += dt;
    if (room.heatAcc >= 1) {
      room.heatAcc -= 1;
      const dmg = 2 + Math.floor((room.t - HEAT_AT) / 15);
      for (const r of rs) if (r.alive) hurt(room, r, dmg, r.x, r.z, 0, null, 'heat');
    }
  }

  if (room.mode === 'pinata') { if (room.t >= PINATA_TIME) endRound(room); return; }
  const alive = rs.filter(r => r.alive).length;
  if (alive <= 1 && rs.length >= 2) { room.endDelay = (room.endDelay ?? 1.6) - dt; if (room.endDelay <= 0) { room.endDelay = undefined; endRound(room); } }
  else if (rs.length < 2) endRound(room);
}

function snapshot(room) {
  const ev = room.events; room.events = [];
  return {
    t: 's', ph: room.phase, ar: room.R || ARENA_R, tm: +room.t.toFixed(2), intro: room.introT > 0 ? Math.ceil(room.introT) : 0,
    heat: room.mode !== 'pinata' && room.t > HEAT_AT, mode: room.mode, left: room.mode === 'pinata' ? Math.max(0, Math.ceil(PINATA_TIME - room.t)) : null,
    pin: room.pinata ? [+room.pinata.x.toFixed(2), +room.pinata.z.toFixed(2), Math.max(0, Math.round(room.pinata.hp)), room.pinata.max, room.pinata.alive ? 1 : 0] : null,
    cd: room.candies.map(c => [c.id, c.x, c.z, c.c]), pp: room.poops.map(p => [+p.x.toFixed(2), +p.z.toFixed(2)]), rt: room.phase === 'results' || room.phase === 'final' ? Math.ceil(room.resultsTimer) : 0,
    r: room.roosters.map(r => [r.pid, +r.x.toFixed(2), +r.y.toFixed(2), +r.z.toFixed(2), +r.face.toFixed(2), r.hp,
      r.alive ? 1 : 0, r.act, !r.onGround || r.dashT > 0 ? 1 : 0, r.stun > 0 ? 1 : 0,
      Math.round(r.stam), (r.blocking ? 1 : 0) | (r.dodgeT > 0 ? 2 : 0) | (r.specT > 0 ? 4 : 0) | (r.dizzyT > 0 && !(r.dizzyWait > 0) ? 8 : 0), r.score, Math.round(r.en), r.special]),
    b: { pool: room.pool, jp: room.jackpot, st: Object.fromEntries(room.stakes) },
    w: Object.fromEntries([...room.players.values()].filter(p => !p.bot).map(p => [p.pid, p.cash])),
    ev,
  };
}

let tickN = 0;
setInterval(() => {
  tickN++;
  for (const room of rooms.values()) {
    step(room, TICK);
    if (tickN % 2 === 0 && room.phase !== 'lobby') broadcast(room, snapshot(room));
  }
}, TICK * 1000);

// clean up empty rooms
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    const anyone = [...room.players.values()].some(p => !p.bot && p.ws && p.ws.readyState === 1);
    if (anyone) room.emptySince = null;
    else if (!room.emptySince) room.emptySince = now;
    else if (now - room.emptySince > 10 * 60 * 1000) rooms.delete(code);
  }
}, 30000);

// ---------- networking ----------
wss.on('connection', (ws) => {
  let room = null, me = null;
  ws.on('message', (raw) => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'create') {
      room = makeRoom(m.pid);
      me = addPlayer(room, m.pid, m.name, ws);
      pushLobby(room);
    } else if (m.t === 'join') {
      const r = rooms.get(String(m.code || '').trim());
      if (!r) return send(ws, { t: 'err', msg: 'No room with that code' });
      room = r;
      me = room.players.get(m.pid);
      if (me && !me.bot) { me.ws = ws; if (m.name) me.name = String(m.name).slice(0, 14); }
      else me = addPlayer(room, m.pid, m.name, ws);
      pushLobby(room);
      if (room.phase !== 'lobby') { send(ws, { t: 'hm', round: room.round, landed: room.landed }); send(ws, { ...snapshot(room), ev: [] }); }
    }
    if (!room || !me) return;
    const isHost = room.host === me.pid;
    switch (m.t) {
      case 'in':
        me.input = { mx: +m.mx || 0, mz: +m.mz || 0, b: (m.b | 0) & 8191 };
        break;
      case 'throw': { // spectators toss $1 at the pit = a $1 bet on the rooster they back
        if (room.phase !== 'fight' || room.introT > 0) break;
        const mine = room.roosters.find(r => r.pid === me.pid);
        if (mine && mine.alive) break;               // fighters can't bet while fighting
        const now = Date.now();
        if (me.cash < 1 || now - me.lastThrow < THROW_MS) break;
        const back = room.roosters.find(r => r.pid === m.back && r.alive);
        if (!back) break;
        let tx = +m.tx || 0, tz = +m.tz || 0; const td = Math.hypot(tx, tz);
        const lim = (room.R || ARENA_R) - 0.4; if (td > lim) { tx *= lim / td; tz *= lim / td; }
        let ox = +m.ox || 0, oz = +m.oz || 0; const od = Math.hypot(ox, oz);
        if (od < 6 || od > 16) { const a = Math.random() * Math.PI * 2; ox = Math.cos(a) * 11.6; oz = Math.sin(a) * 11.6; }
        me.lastThrow = now; me.cash -= 1; room.pool += 1;
        room.stakes.set(back.pid, (room.stakes.get(back.pid) || 0) + 1);
        if (!room.bets.has(me.pid)) room.bets.set(me.pid, new Map());
        const mb = room.bets.get(me.pid); mb.set(back.pid, (mb.get(back.pid) || 0) + 1);
        const dl = Math.hypot(tx - ox, tz - oz) || 1;
        room.coins.push({ tx, tz, t: 0, dx: (tx - ox) / dl, dz: (tz - oz) / dl });
        room.events.push({ k: 'c', ox: +ox.toFixed(2), oy: +(+m.oy || 1.6).toFixed(2), oz: +oz.toFixed(2), tx: +tx.toFixed(2), tz: +tz.toFixed(2), by: me.pid, b: back.pid });
        break;
      }
      case 'look': { // cosmetics: rooster feathers/tail/hat + your fan's hat/poncho
        const L = {}, keys = ['feather', 'tail', 'rhat', 'rhatColor', 'fhat', 'fhatColor', 'poncho', 'ponchoColor', 'skin', 'special'];
        if (m.look && typeof m.look === 'object') for (const k of keys) if (typeof m.look[k] === 'string' && m.look[k].length <= 20) L[k] = m.look[k];
        me.look = L; pushLobby(room); break;
      }
      case 'emote': { // roosters and the crowd can both emote
        const now = Date.now();
        if (room.phase === 'lobby' || !['crow', 'dance', 'flex', 'laugh', 'poop', 'strut'].includes(m.e) || now - (me.lastEmote || 0) < 1500) break;
        me.lastEmote = now; room.events.push({ k: 'emote', v: me.pid, e: m.e });
        const rr = room.roosters.find(x => x.pid === me.pid && x.alive);
        if (m.e === 'poop' && rr && room.phase === 'fight') room.poops.push({ x: rr.x - Math.cos(rr.face) * 0.7, z: rr.z - Math.sin(rr.face) * 0.7, t: 12, arm: 0.6 });
        break;
      }
      case 'leave': {
        const r = room.roosters.find(x => x.pid === me.pid);
        if (r && r.alive && room.phase === 'fight') ko(room, r, null);
        room.players.delete(me.pid);
        if (room.host === me.pid) { const next = [...room.players.values()].find(p => !p.bot && p.ws && p.ws.readyState === 1); if (next) room.host = next.pid; }
        pushLobby(room); room = null; me = null; return;
      }
      case 'mode': { // mid-match changes apply from the next round
        const fighters = [...room.players.values()].filter(p => p.fight && p !== me).length;
        me.fight = !!m.fight && fighters < MAX_FIGHTERS;
        pushLobby(room); break;
      }
      case 'gmode':
        if (isHost && room.phase === 'lobby' && ['last', 'pinata'].includes(m.mode)) { room.mode = m.mode; pushLobby(room); }
        break;
      case 'rounds':
        if (isHost && room.phase === 'lobby' && [1, 3, 5, 7, 10].includes(m.n)) { room.rounds = m.n; pushLobby(room); }
        break;
      case 'bot':
        if (!isHost || room.phase !== 'lobby') break;
        if (m.add) {
          const fighters = [...room.players.values()].filter(p => p.fight).length;
          if (fighters >= MAX_FIGHTERS) break;
          room.botCount++;
          const used = new Set([...room.players.values()].map(p => p.name.replace(' 🤖', '')));
          const name = BOT_NAMES.find(n => !used.has(n)) || 'Bot ' + room.botCount;
          const b = addPlayer(room, 'bot' + room.botCount + '_' + Math.random().toString(36).slice(2, 6), name + ' 🤖', null, true);
          b.fight = true;
        } else {
          const bots = [...room.players.values()].filter(p => p.bot);
          if (bots.length) room.players.delete(bots[bots.length - 1].pid);
        }
        pushLobby(room); break;
      case 'start': {
        const fighters = [...room.players.values()].filter(p => p.fight).length;
        if (!isHost || room.phase !== 'lobby') break;
        if (fighters < 2) { send(ws, { t: 'err', msg: 'Need at least 2 roosters — add a bot' }); break; }
        startRound(room); break;
      }
      case 'lobby':
        if (isHost && room.phase === 'final') backToLobby(room);
        break;
      case 'kick':
        if (isHost && room.phase === 'lobby' && m.pid !== room.host) { room.players.delete(m.pid); pushLobby(room); }
        break;
    }
  });
  ws.on('close', () => {
    if (!room || !me) return;
    if (me.ws !== ws) return; // an old socket after a reconnect
    me.input = { mx: 0, mz: 0, b: 0 };
    // host leaves in lobby -> hand host to someone online
    if (room.host === me.pid) {
      const next = [...room.players.values()].find(p => !p.bot && p !== me && p.ws && p.ws.readyState === 1);
      if (next) room.host = next.pid;
    }
    if (room.phase === 'lobby') room.players.delete(me.pid);
    pushLobby(room);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('The Cockpit on :' + PORT));
module.exports = { rooms, addBump, groundH, G, GS };
