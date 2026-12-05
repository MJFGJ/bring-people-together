import { Server, routePartykitRequest, type Connection } from "partyserver";
import {
  CELEBRATION_MS,
  GRID_COLS,
  GRID_ROWS,
  TILE_COUNT,
  type ClientMessage,
  type Phase,
  type Player,
  type ServerMessage,
} from "../lib/gameTypes";
import type { PostitClientMessage } from "../lib/postitRealtimeTypes";

function shuffledOrder(): number[] {
  const order = Array.from({ length: TILE_COUNT }, (_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

function colorForId(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  }
  const hue = hash % 360;
  return `hsl(${hue}, 75%, 60%)`;
}

function randomHuePair(): [number, number] {
  const startHue = Math.floor(Math.random() * 360);
  const arc = 90 + Math.random() * 90; // 90-180 degrees apart, always a clear shift
  const sign = Math.random() < 0.5 ? -1 : 1;
  const endHue = Math.floor((startHue + sign * arc + 360) % 360);
  return [startHue, endHue];
}

function todayKey(): string {
  return new Date().toISOString().slice(0, 10); // YYYY-MM-DD, UTC
}

export class SpectrumRoom extends Server {
  players = new Map<string, Player>();
  phase: Phase = "solving";
  order: number[] = shuffledOrder();
  huePair: [number, number] = randomHuePair();
  startedAt: number = Date.now();
  elapsedMs: number | null = null;
  totalCompleted = 0;
  completedToday = 0;
  lastResetDate = todayKey();
  celebrationTimer: ReturnType<typeof setTimeout> | null = null;

  async onStart() {
    const stored = await this.ctx.storage.get<{
      totalCompleted: number;
      completedToday: number;
      lastResetDate: string;
    }>("stats");
    if (stored) {
      this.totalCompleted = stored.totalCompleted;
      this.completedToday = stored.lastResetDate === todayKey() ? stored.completedToday : 0;
      this.lastResetDate = todayKey();
    }
  }

  async saveStats() {
    await this.ctx.storage.put("stats", {
      totalCompleted: this.totalCompleted,
      completedToday: this.completedToday,
      lastResetDate: this.lastResetDate,
    });
  }

  onConnect(connection: Connection) {
    this.sendState(connection);
  }

  onClose(connection: Connection) {
    this.players.delete(connection.id);
    this.broadcastState();
  }

  onMessage(connection: Connection, raw: string | ArrayBuffer | ArrayBufferView) {
    if (typeof raw !== "string") return;
    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }

    console.log("onMessage type:", (msg as { type?: string }).type);

    if (msg.type === "join") {
      this.handleJoin(connection, msg.name);
    } else if (msg.type === "rename") {
      this.handleRename(connection, msg.name);
    } else if (msg.type === "swap") {
      this.handleSwap(msg.slotA, msg.slotB);
    } else if (msg.type === "cursor") {
      const player = this.players.get(connection.id);
      if (!player) return;
      this.broadcast(
        JSON.stringify({
          type: "cursor",
          playerId: connection.id,
          x: msg.x,
          y: msg.y,
          color: player.color,
          name: player.name,
          holding: msg.holding,
        }),
        [connection.id]
      );
    } else if ((msg as { type: string }).type === "__admin_set_stats") {
      // Temporary one-off data-correction hook — removed right after use.
      const m = msg as unknown as { totalCompleted: number; completedToday: number };
      console.log("admin_set_stats applying:", m.totalCompleted, m.completedToday);
      this.totalCompleted = m.totalCompleted;
      this.completedToday = m.completedToday;
      this.lastResetDate = todayKey();
      this.saveStats();
      this.broadcastState();
      console.log("admin_set_stats applied, now:", this.totalCompleted, this.completedToday);
    }
  }

  handleJoin(connection: Connection, name: string) {
    if (this.players.has(connection.id)) {
      this.broadcastState();
      return;
    }
    const trimmed = name.trim().slice(0, 20) || "Adventurer";
    this.players.set(connection.id, { id: connection.id, name: trimmed, color: colorForId(connection.id) });
    this.broadcastState();
  }

  handleRename(connection: Connection, name: string) {
    const player = this.players.get(connection.id);
    if (!player) return;
    player.name = name.trim().slice(0, 20) || player.name;
    this.broadcastState();
  }

  handleSwap(slotA: number, slotB: number) {
    if (this.phase !== "solving") return;
    if (
      !Number.isInteger(slotA) ||
      !Number.isInteger(slotB) ||
      slotA < 0 ||
      slotB < 0 ||
      slotA >= TILE_COUNT ||
      slotB >= TILE_COUNT ||
      slotA === slotB
    ) {
      return;
    }

    const tmp = this.order[slotA];
    this.order[slotA] = this.order[slotB];
    this.order[slotB] = tmp;

    if (this.order.every((tileId, i) => tileId === i)) {
      this.handleSolved();
    }

    this.broadcastState();
  }

  handleSolved() {
    this.phase = "won";
    this.elapsedMs = Date.now() - this.startedAt;

    if (this.lastResetDate !== todayKey()) {
      this.lastResetDate = todayKey();
      this.completedToday = 0;
    }
    this.totalCompleted += 1;
    this.completedToday += 1;
    this.saveStats();

    if (this.celebrationTimer) clearTimeout(this.celebrationTimer);
    this.celebrationTimer = setTimeout(() => {
      this.celebrationTimer = null;
      this.order = shuffledOrder();
      this.huePair = randomHuePair();
      this.phase = "solving";
      this.startedAt = Date.now();
      this.elapsedMs = null;
      this.broadcastState();
    }, CELEBRATION_MS);
  }

  send(connection: Connection, message: ServerMessage) {
    connection.send(JSON.stringify(message));
  }

  sendState(connection: Connection) {
    this.send(connection, { type: "state", state: this.currentState() });
  }

  broadcastState() {
    const message: ServerMessage = { type: "state", state: this.currentState() };
    this.broadcast(JSON.stringify(message));
  }

  currentState() {
    const solvedCount = this.order.reduce((n, tileId, i) => n + (tileId === i ? 1 : 0), 0);
    return {
      phase: this.phase,
      players: [...this.players.values()],
      order: this.order,
      cols: GRID_COLS,
      rows: GRID_ROWS,
      tileCount: TILE_COUNT,
      solvedCount,
      startHue: this.huePair[0],
      endHue: this.huePair[1],
      elapsedMs: this.elapsedMs,
      totalCompleted: this.totalCompleted,
      completedToday: this.completedToday,
    };
  }
}

export class PostitRoom extends Server {
  players = new Map<string, { name: string; color: string }>();

  onClose(connection: Connection) {
    this.players.delete(connection.id);
    this.broadcastPresence();
  }

  onMessage(connection: Connection, raw: string | ArrayBuffer | ArrayBufferView) {
    if (typeof raw !== "string") return;
    let msg: PostitClientMessage;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }

    if (msg.type === "join") {
      this.players.set(connection.id, { name: msg.name.trim().slice(0, 40) || "Teammate", color: msg.color });
      this.broadcastPresence();
    } else if (msg.type === "cursor") {
      const player = this.players.get(connection.id);
      if (!player) return;
      this.broadcast(
        JSON.stringify({
          type: "cursor",
          playerId: connection.id,
          x: msg.x,
          y: msg.y,
          color: player.color,
          name: player.name,
          location: msg.location,
        }),
        [connection.id]
      );
    }
  }

  broadcastPresence() {
    const players = [...this.players.entries()].map(([id, p]) => ({ id, ...p }));
    this.broadcast(JSON.stringify({ type: "presence", players }));
  }
}

// Shares the whole Postit `groups` tree across every visitor to the site —
// whoever connects gets the last-synced snapshot, and every client just
// pushes its full local copy back up on every change (last write wins; this
// is a quick-and-dirty prototype for user testing, not a CRDT).
export class PostitAppRoom extends Server {
  // Hibernate between messages: this room is "always connected" for every
  // visitor to the site, so without hibernation its Durable Object never
  // goes idle and burns through the free tier's daily duration budget in
  // hours. It holds no per-connection memory (everything lives in
  // ctx.storage), so there's nothing to lose by evicting it between messages.
  static options = { hibernate: true };

  async onConnect(connection: Connection) {
    const stored = await this.ctx.storage.get<unknown>("groups");
    if (stored !== undefined) {
      connection.send(JSON.stringify({ type: "sync", groups: stored }));
    }
  }

  async onMessage(connection: Connection, raw: string | ArrayBuffer | ArrayBufferView) {
    if (typeof raw !== "string") return;
    let msg: { type?: string; groups?: unknown };
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (msg.type === "sync" && msg.groups !== undefined) {
      await this.ctx.storage.put("groups", msg.groups);
      this.broadcast(raw, [connection.id]);
    }
  }
}

const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "content-type",
};

// Photos ride as a short /media/<key> URL instead of an inline base64 data
// URL, so a group's synced snapshot stays small regardless of how many or
// how large the photos are — see the PostitAppRoom comment above.
async function handleUpload(request: Request, env: Env): Promise<Response> {
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.startsWith("image/")) {
    return new Response("Only image uploads are allowed", { status: 400, headers: CORS_HEADERS });
  }
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > 8 * 1024 * 1024) {
    return new Response("Image too large", { status: 413, headers: CORS_HEADERS });
  }
  const ext = contentType.split("/")[1]?.split(";")[0]?.replace(/[^a-z0-9]/gi, "") || "jpg";
  const key = `${crypto.randomUUID()}.${ext}`;
  await env.PHOTOS.put(key, bytes, { httpMetadata: { contentType } });
  return new Response(JSON.stringify({ url: `/media/${key}` }), {
    headers: { "content-type": "application/json", ...CORS_HEADERS },
  });
}

async function handleMediaGet(key: string, env: Env): Promise<Response> {
  const obj = await env.PHOTOS.get(key);
  if (!obj) return new Response("Not found", { status: 404 });
  return new Response(obj.body, {
    headers: {
      "content-type": obj.httpMetadata?.contentType || "application/octet-stream",
      "cache-control": "public, max-age=31536000, immutable",
    },
  });
}

export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url);

    if (url.pathname === "/upload") {
      if (request.method === "OPTIONS") return new Response(null, { headers: CORS_HEADERS });
      if (request.method === "POST") return handleUpload(request, env);
    }

    const mediaMatch = request.method === "GET" && url.pathname.match(/^\/media\/([a-zA-Z0-9_-]+\.[a-z0-9]+)$/);
    if (mediaMatch) return handleMediaGet(mediaMatch[1], env);

    return (await routePartykitRequest(request, env)) || new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
