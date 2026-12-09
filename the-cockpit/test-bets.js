// Watchers throw coins & bet during a bot round; checks money is conserved and terrain grows.
process.env.PORT = 3997;
const { rooms, groundH } = require('./server.js');
const WebSocket = require('ws');
const sleep = ms => new Promise(r => setTimeout(r, ms));
function client(pid) {
  const ws = new WebSocket('ws://localhost:3997'); const c = { ws, pid, room: null, snap: null, coins: 0, bonks: 0, hm: null };
  ws.on('message', d => { const m = JSON.parse(d); if (m.t === 'room') c.room = m; if (m.t === 'hm') c.hm = m;
    if (m.t === 's') { c.snap = m; c.coins += m.ev.filter(e => e.k === 'c').length; c.bonks += m.ev.filter(e => e.k === 'bonk').length; } });
  c.send = o => ws.send(JSON.stringify(o)); c.open = new Promise(r => ws.on('open', r)); return c;
}
(async () => {
  const h = client('h'); await h.open; h.send({ t: 'create', pid: 'h', name: 'Cesar' }); await sleep(150);
  const code = h.room.code; h.send({ t: 'mode', fight: false }); h.send({ t: 'rounds', n: 3 });
  const w = client('w'); await w.open; w.send({ t: 'join', code, pid: 'w', name: 'Patrick' }); await sleep(100); w.send({ t: 'mode', fight: false });
  for (let i = 0; i < 4; i++) h.send({ t: 'bot', add: true });
  await sleep(200); h.send({ t: 'start' }); await sleep(3300);
  const total0 = 200;
  const room = rooms.get(code);
  const thrower = setInterval(() => {
    if (!h.snap || h.snap.ph !== 'fight') return;
    const alive = h.snap.r.filter(r => r[6]); if (!alive.length) return;
    const t = alive[0];
    h.send({ t: 'throw', tx: t[1], tz: t[3], ox: 0, oz: 11.6, back: t[0] });
    w.send({ t: 'throw', tx: 2, tz: 2, ox: 11.6, oz: 0, back: alive[alive.length - 1][0] });
  }, 100);
  await sleep(2500);
  let maxH = 0; for (const v of room.grid) maxH = Math.max(maxH, v);
  console.log('pool', h.snap.b.pool, 'stakes', JSON.stringify(h.snap.b.st), 'wallets', JSON.stringify(h.snap.w), 'max bump', maxH.toFixed(2));
  // late joiner gets the heightmap
  const l = client('l'); await l.open; l.send({ t: 'join', code, pid: 'l', name: 'Late' }); await sleep(300);
  console.log('late joiner got', l.hm ? l.hm.landed.length : 0, 'landed coins, cash', l.room.players.find(p => p.pid === 'l').cash);
  while (h.room.phase === 'fight') await sleep(200);
  clearInterval(thrower);
  const R = h.room.results;
  const cash = h.room.players.filter(p => !p.bot).reduce((a, p) => a + p.cash, 0);
  console.log('winner', R.winner, 'bets', JSON.stringify(R.bets));
  console.log('cash total', cash, '+ carried', room.jackpot, '= ', cash + room.jackpot, '(expect', total0 + 100, ')');
  console.log('coin events', h.coins, 'bonks', h.bonks, 'thrower rate limited:', h.coins < 2 * 2500 / 100);
  process.exit(0);
})();
