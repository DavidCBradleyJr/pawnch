import type { TurnServerConfig } from 'trystero';
import type { Link, Wire } from './protocol';

/** Changing this puts players in a separate world. */
const APP = 'pawnch-chess-v1';
const env = import.meta.env;
let leaving: Promise<unknown> = Promise.resolve();

/** Asks the optional serverless function for short-lived relay credentials. Play goes on without them. */
async function turnServers(): Promise<TurnServerConfig[]> {
  const url = env.VITE_TURN_ENDPOINT as string | undefined;
  if (!url) return [];
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(4000) });
    const list = ((await r.json()) as { iceServers?: TurnServerConfig | TurnServerConfig[] }).iceServers ?? [];
    return (Array.isArray(list) ? list : [list]).filter((s) => s.credential);
  } catch { return []; }
}

function relays(): string[] | undefined {
  const query = new URLSearchParams(location.search);
  const text = (query.has('debug') && query.get('relay')) || (env.VITE_NOSTR_RELAYS as string | undefined);
  return text ? text.split(',').map((s) => s.trim()).filter(Boolean) : undefined;
}

/** Joins a room. `identity` is this player's saved key; the one in use is handed to `keep`. */
export async function openRoom(code: string, identity: string | null, keep: (identity: string) => void): Promise<Link> {
  const { joinRoom, createUserIdentity, exportUserIdentity, importUserIdentity } = await import('trystero');
  const me = identity ? await importUserIdentity(identity) : await createUserIdentity();
  keep(exportUserIdentity(me));
  const turnConfig = await turnServers(), urls = relays();
  await leaving;
  const room = joinRoom({ appId: APP, identity: me, maxUsers: 2, ...(turnConfig.length ? { turnConfig } : {}), ...(urls ? { relayConfig: { urls } } : {}) }, code);
  const wire = room.makeAction<any>('pawnch');
  const users = new Map<string, string>();
  const link: Link = {
    onpeer: () => undefined, ongone: () => undefined, onmessage: () => undefined, onproblem: () => undefined,
    // A send can only fail because the other side is leaving, which `ongone` reports.
    send: (m: Wire, peer) => { wire.send(m, { target: peer }).catch(() => undefined); },
    user: (peer) => users.get(peer) ?? peer,
    close: () => { leaving = room.leave().catch(() => undefined); },
  };
  room.onPeerJoin(({ peerId, userId }) => { users.set(peerId, userId); link.onpeer(peerId); }, { replay: true });
  room.onPeerLeave(({ peerId }) => link.ongone(peerId));
  wire.onMessage((m, { peerId, userId }) => { users.set(peerId, userId); link.onmessage(m as Wire, peerId); });
  room.onError((e) => {
    if (e.code === 'room-full') { if (!Object.keys(room.getPeers()).length) link.onproblem('full'); }
    else if (e.code === 'peer-connect-failed') link.onproblem('nat');
    else if (e.code === 'relay-failed') link.onproblem('relay');
  });
  return link;
}
