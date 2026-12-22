// A tiny Nostr relay for tests, so two browsers can meet without the internet.
import { WebSocketServer } from 'ws';

const port = Number(process.argv[2] ?? 7447), clients = new Set(), recent = [];
const match = (f, e) => (!f.kinds || f.kinds.includes(e.kind)) && (!f.since || e.created_at >= f.since) && (!f.authors || f.authors.includes(e.pubkey))
  && Object.entries(f).every(([k, v]) => k[0] !== '#' || e.tags.some((t) => t[0] === k[1] && v.includes(t[1])));
new WebSocketServer({ port }).on('connection', (ws) => {
  const subs = new Map(), send = (m) => ws.readyState === 1 && ws.send(JSON.stringify(m));
  const c = { offer: (e) => { for (const [id, fs] of subs) if (fs.some((f) => match(f, e))) send(['EVENT', id, e]); } };
  clients.add(c);
  ws.on('close', () => clients.delete(c));
  ws.on('message', (raw) => {
    const [type, a, ...rest] = JSON.parse(String(raw));
    if (type === 'REQ') { subs.set(a, rest); for (const e of recent) if (rest.some((f) => match(f, e))) send(['EVENT', a, e]); send(['EOSE', a]); }
    if (type === 'CLOSE') subs.delete(a);
    if (type === 'EVENT') { recent.push(a); if (recent.length > 200) recent.shift(); send(['OK', a.id, true, '']); for (const x of clients) x.offer(a); }
  });
});
console.log(`relay on ws://localhost:${port}`);
