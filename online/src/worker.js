// The rooms of Ping Swing on the web. A screen (the game page on a TV or PC) opens a room under a
// six-digit code; up to two phones come into it with that code. What they say to each other is passed
// on unread. The motion of a phone goes straight to the screen where the two can reach each other
// (public/js/relay.js), and through here where they cannot.
//
// GET /ws/<code>?role=screen|pad&id=<secret of that page>[&slot=1|2]   a WebSocket
//
//   pad -> room       text                      the screen gets it as  <slot>text
//   screen -> room    <slot>text  or  *text     that phone, or both, get it as  text
//   room -> either    !{json}                   {t:'peer', slot, here}  to the screen
//                                               {t:'welcome', slot}, {t:'screen', here}  to a phone
//   'ping' is answered with 'pong' without waking the room.
//
// A phone that has not been heard of for a while, not even a 'ping', is taken to have gone as soon as
// another one comes: its place is free again. If it was only asleep, it connects anew.
//
// Closed with 4000: the same page has connected anew; 4403: two phones are in already;
// 4404: there is no such room; 4409: the code is another screen's; 1008: not what a page would do.
import { DurableObject } from 'cloudflare:workers';

const SLOTS = [1, 2];
const MAX_CHARS = 8192;
const PER_SECOND = 200, BURST = 600;          // messages; a phone's motion is 60 a second
const QUIET_MS = 20 * 1000;                   // a phone says 'ping' every 5 s (relay.js, RoomLink.kt)
const EMPTY_MS = 10 * 60 * 1000;              // a room is kept this long for a screen that has gone

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.rates = new WeakMap();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async fetch(request) {
    const query = new URL(request.url).searchParams;
    const role = query.get('role'), id = query.get('id');
    const { 0: client, 1: server } = new WebSocketPair();
    const refusal = role === 'screen' ? await this.addScreen(server, id) : await this.addPad(server, id, Number(query.get('slot')));
    if (refusal) {
      // Accepted and closed again, because a page is told nothing about a connection that is refused.
      server.accept();
      server.close(refusal[0], refusal[1]);
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  live(role) {
    return this.ctx.getWebSockets(role).filter((ws) => ws.readyState === WebSocket.OPEN && !ws.deserializeAttachment()?.gone);
  }

  drop(ws, code, reason) {
    ws.serializeAttachment({ ...ws.deserializeAttachment(), gone: true });
    try { ws.close(code, reason); } catch { /* it has gone already */ }
  }

  tell(ws, message) {
    try { ws.send('!' + JSON.stringify(message)); } catch { /* its close is on the way */ }
  }

  async addScreen(ws, id) {
    const owner = await this.ctx.storage.get('owner');
    if (owner && owner !== id) return [4409, 'taken'];
    if (!owner) await this.ctx.storage.put('owner', id);
    await this.ctx.storage.deleteAlarm();
    for (const old of this.live('screen')) this.drop(old, 4000, 'replaced');
    this.ctx.acceptWebSocket(ws, ['screen']);
    ws.serializeAttachment({ role: 'screen', id });
    for (const pad of this.live('pad')) {
      this.tell(ws, { t: 'peer', slot: pad.deserializeAttachment().slot, here: true });
      this.tell(pad, { t: 'screen', here: true });
    }
    return null;
  }

  // When this connection was last heard of.
  heardAt(ws) {
    return Math.max(ws.deserializeAttachment().since, this.rates.get(ws)?.at || 0, this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() || 0);
  }

  async addPad(ws, id, wanted) {
    if (!await this.ctx.storage.get('owner')) return [4404, 'no such room'];
    for (const old of this.live('pad')) {
      const was = old.deserializeAttachment();
      if (was.id === id || Date.now() - this.heardAt(old) < QUIET_MS) continue;
      this.drop(old, 1001, 'quiet');
      await this.left(was);
    }
    let slot = 0;
    for (const old of this.live('pad')) {
      const was = old.deserializeAttachment();
      if (was.id !== id) continue;
      slot = was.slot;
      this.drop(old, 4000, 'replaced');
    }
    if (!slot) {
      const taken = this.live('pad').map((pad) => pad.deserializeAttachment().slot);
      const free = SLOTS.filter((n) => !taken.includes(n));
      if (!free.length) return [4403, 'full'];
      slot = free.includes(wanted) ? wanted : free[0];
    }
    this.ctx.acceptWebSocket(ws, ['pad']);
    ws.serializeAttachment({ role: 'pad', id, slot, since: Date.now() });
    this.tell(ws, { t: 'welcome', slot });
    const screens = this.live('screen');
    this.tell(ws, { t: 'screen', here: screens.length > 0 });
    for (const screen of screens) this.tell(screen, { t: 'peer', slot, here: true });
    return null;
  }

  // Whether this connection has said no more than a page would.
  within(ws) {
    const now = Date.now(), rate = this.rates.get(ws) || { left: BURST, at: now };
    rate.left = Math.min(BURST, rate.left + (now - rate.at) / 1000 * PER_SECOND) - 1;
    rate.at = now;
    this.rates.set(ws, rate);
    return rate.left > 0;
  }

  async webSocketMessage(ws, text) {
    const from = ws.deserializeAttachment();
    if (!from || from.gone) return;
    if (typeof text !== 'string' || text.length > MAX_CHARS || !this.within(ws)) {
      this.drop(ws, 1008, 'too much');
      await this.left(from);
      return;
    }
    if (from.role === 'pad') {
      for (const screen of this.live('screen')) screen.send(from.slot + text);
      return;
    }
    // Only the room itself speaks with a '!'.
    if (text[1] === '!') return;
    for (const pad of this.live('pad')) {
      if (text[0] === '*' || text[0] === String(pad.deserializeAttachment().slot)) pad.send(text.slice(1));
    }
  }

  async webSocketClose(ws) {
    const from = ws.deserializeAttachment();
    try { ws.close(); } catch { /* closed both ways */ }
    if (!from || from.gone) return;
    ws.serializeAttachment({ ...from, gone: true });
    await this.left(from);
  }

  async webSocketError(ws) { await this.webSocketClose(ws); }

  async left(who) {
    if (who.role === 'pad') {
      for (const screen of this.live('screen')) this.tell(screen, { t: 'peer', slot: who.slot, here: false });
    } else if (!this.live('screen').length) {
      for (const pad of this.live('pad')) this.tell(pad, { t: 'screen', here: false });
      await this.ctx.storage.setAlarm(Date.now() + EMPTY_MS);
    }
  }

  async alarm() {
    if (this.live('screen').length) return;
    for (const pad of this.live('pad')) this.drop(pad, 4404, 'no such room');
    await this.ctx.storage.deleteAll();
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url), room = /^\/ws\/(\d{6})$/.exec(url.pathname);
    if (!room) return new Response('Not found', { status: 404 });
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('A WebSocket is expected here', { status: 426 });
    // Only this site's own pages.
    let origin = '';
    try { origin = new URL(request.headers.get('Origin')).host; } catch { /* none, or not one */ }
    if (origin !== url.host) return new Response('Forbidden', { status: 403 });
    if (!['screen', 'pad'].includes(url.searchParams.get('role')) || !/^[a-z0-9]{16,40}$/.test(url.searchParams.get('id') || '')) {
      return new Response('Bad request', { status: 400 });
    }
    const { success } = await env.JOINS.limit({ key: request.headers.get('CF-Connecting-IP') || 'unknown' });
    if (!success) return new Response('Too many tries: wait a minute', { status: 429 });
    return env.ROOM.getByName(room[1]).fetch(request);
  },
};
