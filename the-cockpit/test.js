// Simulates a host + 2 phones + late joiner + bots through a full 3-round match.
process.env.PORT = 3999;
require('./server.js');
const WebSocket = require('ws');
const sleep = ms => new Promise(r => setTimeout(r, ms));

function client(pid, name) {
  const ws = new WebSocket('ws://localhost:3999');
  const c = { ws, pid, room: null, snap: null, errs: [], koSeen: 0 };
  ws.on('message', d => {
    const m = JSON.parse(d);
    if (m.t === 'room') c.room = m;
    if (m.t === 's') { c.snap = m; c.koSeen += m.ev.filter(e => e.k === 'ko').length; }
    if (m.t === 'err') c.errs.push(m.msg);
  });
  c.send = o => ws.send(JSON.stringify(o));
  c.open = new Promise(r => ws.on('open', r));
  return c;
}

(async () => {
  const host = client('h1', 'Cesar'); await host.open;
  host.send({ t: 'create', pid: 'h1', name: 'Cesar' }); await sleep(200);
  const code = host.room.code; console.log('room', code);
  const a = client('a1', 'Rameses'); await a.open; a.send({ t: 'join', code, pid: 'a1', name: 'Rameses' });
  const w = client('w1', 'Patrick'); await w.open; w.send({ t: 'join', code, pid: 'w1', name: 'Patrick' });
  await sleep(200);
  w.send({ t: 'mode', fight: false });
  host.send({ t: 'start' }); await sleep(100); // should still work (2 fighters)
  console.assert(host.room.phase === 'fight', 'started with 2 humans');
  // restart flow in lobby with bots: wait for a quick round by letting bots fight
  console.log('phase', host.room.phase, 'fighters', host.snap ? host.snap.r.length : '?');
  // humans run around pecking randomly
  const drive = setInterval(() => {
    for (const c of [host, a]) c.send({ t: 'in', mx: Math.random() * 2 - 1, mz: Math.random() * 2 - 1, b: [0, 1, 32, 64, 128, 2, 16][Math.floor(Math.random() * 7)] });
  }, 60);
  // late joiner mid-round
  await sleep(1500);
  const late = client('l1', 'Late'); await late.open; late.send({ t: 'join', code, pid: 'l1', name: 'Late' });
  await sleep(300);
  const lp = host.room.players.find(p => p.pid === 'l1');
  console.log('late joiner fight flag (should be false):', lp.fight);
  // wait for round to end (heat guarantees it)
  let t0 = Date.now();
  while (host.room.phase === 'fight' && Date.now() - t0 > -1 && Date.now() - t0 < 120000) await sleep(200);
  console.log('round1 ended after', ((Date.now() - t0) / 1000).toFixed(1), 's', JSON.stringify(host.room.results.placements));
  console.log('phase now', host.room.phase, '(1 round default is 3 → results)');
  while (host.room.phase !== 'final') await sleep(300);
  clearInterval(drive);
  console.log('FINAL totals', host.room.players.map(p => p.name + ':' + p.points).join(', '));
  console.log('watcher saw snapshots:', !!w.snap, 'kos seen by watcher:', w.koSeen);
  host.send({ t: 'lobby' }); await sleep(200);
  console.log('back to', host.room.phase, 'points reset:', host.room.players.every(p => p.points === 0));
  // bots round
  host.send({ t: 'rounds', n: 1 });
  for (let i = 0; i < 6; i++) host.send({ t: 'bot', add: true });
  await sleep(200);
  console.log('fighters with bots', host.room.players.filter(p => p.fight).length, '(max 8)');
  host.send({ t: 'start' });
  t0 = Date.now();
  while (host.room.phase !== 'final') await sleep(300);
  console.log('bot round took', ((Date.now() - t0) / 1000).toFixed(1), 's; winner:', host.room.results.winner, 'kos:', host.koSeen);
  // reconnect: drop a's socket mid-lobby-free phase and rejoin
  a.ws.close(); await sleep(200);
  const a2 = client('a1', 'Rameses'); await a2.open; a2.send({ t: 'join', code, pid: 'a1' }); await sleep(200);
  console.log('reconnect kept points:', a2.room.players.find(p => p.pid === 'a1').points, 'errors:', [host, a, w, late].flatMap(c => c.errs));
  process.exit(0);
})();
