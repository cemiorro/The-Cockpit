process.env.PORT = 3996;
require('./server.js');
const WebSocket = require('ws'); const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const ws = new WebSocket('ws://localhost:3996'); let room, kinds = {};
  ws.on('message', d => { const m = JSON.parse(d); if (m.t === 'room') room = m; if (m.t === 's') for (const e of m.ev) kinds[e.k] = (kinds[e.k] || 0) + 1; });
  await new Promise(r => ws.on('open', r)); const send = o => ws.send(JSON.stringify(o));
  send({ t: 'create', pid: 'h', name: 'Cesar' }); await sleep(100);
  for (let i = 0; i < 5; i++) send({ t: 'bot', add: true }); send({ t: 'rounds', n: 1 }); await sleep(100); send({ t: 'start' });
  let i = 0; const iv = setInterval(() => send({ t: 'in', mx: Math.sin(i / 10), mz: Math.cos(i / 13), b: [0, 1, 0, 2, 0, 128, 0, 32, 256, 256, 0, 512][i++ % 12] }), 60);
  while (!room || room.phase !== 'final') await sleep(200);
  clearInterval(iv); console.log('hit kinds:', JSON.stringify(kinds)); console.log('placements', room.results.placements.map(p => p.name + ' #' + p.place).join(', ')); process.exit(0);
})();
