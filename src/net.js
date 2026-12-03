// PeerJS WebRTC wrapper: host-authoritative star topology. Room link: <page>#room=<id>
import Peer from 'peerjs';
export const roomLink = (id) => location.href.split('#')[0] + '#room=' + id;
export class Net {
  constructor(h) { this.h = h; this.conns = new Map(); this.peer = null; this.role = null; this.id = null; this.dead = false; this.tries = 0; }
  host() {
    this.role = 'host'; const id = 'strikezone-' + Math.random().toString(36).slice(2, 8); this.id = id;
    const peer = new Peer(id, { debug: 0 }); this.peer = peer;
    peer.on('open', () => this.h.open?.(id));
    peer.on('connection', (c) => {
      c.on('open', () => { this.conns.set(c.peer, c); this.h.conn?.(c.peer); });
      c.on('data', (m) => this.h.msg?.(c.peer, m));
      c.on('close', () => { if (this.conns.delete(c.peer)) this.h.close?.(c.peer); });
      c.on('error', () => { if (this.conns.delete(c.peer)) this.h.close?.(c.peer); });
    });
    peer.on('disconnected', () => { if (!this.dead) try { peer.reconnect(); } catch { } });
    peer.on('error', (e) => { if (e.type === 'unavailable-id') { this.destroy(); this.dead = false; this.host(); } else if (e.type !== 'peer-unavailable') this.h.error?.(e.type); });
  }
  join(id) {
    this.role = 'client'; this.id = id; const peer = new Peer({ debug: 0 }); this.peer = peer;
    peer.on('open', () => this.connect());
    peer.on('disconnected', () => { if (!this.dead) try { peer.reconnect(); } catch { } });
    peer.on('error', (e) => {
      if (e.type === 'peer-unavailable') { if (++this.tries > 8) this.h.error?.('notfound'); else setTimeout(() => this.connect(), 2000); }
      else this.h.error?.(e.type);
    });
  }
  connect() {
    if (this.dead || this.conn?.open) return;
    const c = this.peer.connect(this.id, { reliable: true, serialization: 'json' }); this.conn = c;
    c.on('open', () => { this.tries = 0; this.h.open?.(this.id); });
    c.on('data', (m) => this.h.msg?.('host', m));
    c.on('close', () => { if (!this.dead) this.h.close?.('host'); });
  }
  send(to, m) { if (this.role === 'client') { if (this.conn?.open) this.conn.send(m); return; } const c = this.conns.get(to); if (c?.open) try { c.send(m); } catch { } }
  broadcast(m, except) { for (const [id, c] of this.conns) if (id !== except && c.open) try { c.send(m); } catch { } }
  destroy() { this.dead = true; try { this.peer?.destroy(); } catch { } this.conns.clear(); }
}
