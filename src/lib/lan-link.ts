"use client";
// The local-network kitchen link. While the internet works, devices are introduced through the server
// (/api/lan); then each counter keeps a direct WebRTC data channel to every kitchen screen and printer
// station over the restaurant's Wi-Fi. Those channels keep working when the internet line is down, so
// kitchen tickets made in offline billing still reach the kitchen. (The Wi-Fi router needs power.)

export type LanRole = "counter" | "kitchen" | "printer";

/** A kitchen ticket sent over the link. `html` is the printable slip. */
export interface LanKot {
  type: "kot";
  id: string;
  label: string;
  time: string;
  lines: Array<{ quantity: number; name: string; variant: string | null }>;
  html: string;
}

type Message = LanKot | { type: "ping" } | { type: "ack"; id: string };

interface Conn {
  pc: RTCPeerConnection;
  channel: RTCDataChannel | null;
  role: LanRole;
  since: number;
}

const POLL_MS = 10_000;
/** Without an answer by then, an offer is dropped and made again. */
const PENDING_MS = 30_000;

function newPeerId() {
  return `p_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

/** Waits until the browser has found its local network addresses (or a few seconds pass). */
function gathered(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      pc.removeEventListener("icegatheringstatechange", check);
      resolve();
    };
    const check = () => pc.iceGatheringState === "complete" && done();
    pc.addEventListener("icegatheringstatechange", check);
    setTimeout(done, 4000);
  });
}

export class LanLink {
  readonly peerId: string;
  private conns = new Map<string, Conn>();
  private outbox: Array<{ to: string; kind: "offer" | "answer"; payload: string }> = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private pinger: ReturnType<typeof setInterval> | null = null;
  private stopped = false;
  enabled: boolean | null = null;

  constructor(
    private role: LanRole,
    private onMessage: (m: LanKot, from: string) => void = () => undefined,
    private onChange: () => void = () => undefined,
    private name?: string
  ) {
    let id: string | null = null;
    try {
      id = sessionStorage.getItem(`lan:${role}`);
      if (!id) sessionStorage.setItem(`lan:${role}`, (id = newPeerId()));
    } catch {
      // storage blocked: a new id each time
    }
    this.peerId = id ?? newPeerId();
  }

  start() {
    if (typeof RTCPeerConnection === "undefined") return;
    this.poll();
    this.timer = setInterval(() => this.poll(), POLL_MS);
    // Keeps the channels warm and notices a device that went away.
    this.pinger = setInterval(() => {
      for (const c of this.conns.values()) if (c.channel?.readyState === "open") c.channel.send(JSON.stringify({ type: "ping" }));
    }, 15_000);
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    if (this.pinger) clearInterval(this.pinger);
    for (const c of this.conns.values()) c.pc.close();
    this.conns.clear();
  }

  /** Open channels, by the role of the device at the other end. */
  counts() {
    let kitchens = 0;
    let printers = 0;
    for (const c of this.conns.values()) {
      if (c.channel?.readyState !== "open") continue;
      if (c.role === "kitchen") kitchens += 1;
      if (c.role === "printer") printers += 1;
    }
    return { kitchens, printers };
  }

  /** How many devices this one has an open channel with. */
  connected() {
    let n = 0;
    for (const c of this.conns.values()) if (c.channel?.readyState === "open") n += 1;
    return n;
  }

  /** Sends a kitchen ticket to every connected kitchen screen and printer station. */
  sendKot(kot: LanKot) {
    for (const c of this.conns.values()) if (c.channel?.readyState === "open") c.channel.send(JSON.stringify(kot));
    return this.counts();
  }

  private async poll() {
    if (this.stopped || !navigator.onLine) return;
    const signals = this.outbox.splice(0);
    try {
      const res = await fetch("/api/lan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ peerId: this.peerId, role: this.role, name: this.name ?? null, signals }),
        cache: "no-store",
      });
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { enabled: boolean; peers?: Array<{ peerId: string; role: LanRole }>; signals?: Array<{ from: string; kind: string; payload: string }> };
      this.enabled = data.enabled;
      if (!data.enabled) {
        // Switched off in Settings: ask again much later.
        if (this.timer) clearInterval(this.timer);
        this.timer = setInterval(() => this.poll(), 10 * 60_000);
        return;
      }
      for (const s of data.signals ?? []) await this.receive(s.from, s.kind, s.payload, data.peers ?? []);
      if (this.role === "counter") {
        for (const p of data.peers ?? []) {
          if (p.role === "counter") continue;
          const c = this.conns.get(p.peerId);
          const stale = c && c.channel?.readyState !== "open" && Date.now() - c.since > PENDING_MS;
          if (!c || stale) await this.offer(p.peerId, p.role);
        }
      }
    } catch {
      // Not sent: send these again next time.
      this.outbox.unshift(...signals);
    }
  }

  private track(peer: string, role: LanRole, pc: RTCPeerConnection) {
    const old = this.conns.get(peer);
    if (old && old.pc !== pc) old.pc.close();
    const conn: Conn = { pc, channel: null, role, since: Date.now() };
    this.conns.set(peer, conn);
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "closed") {
        if (this.conns.get(peer)?.pc === pc) this.conns.delete(peer);
        this.onChange();
      }
    };
    return conn;
  }

  private wire(peer: string, conn: Conn, channel: RTCDataChannel) {
    conn.channel = channel;
    channel.onopen = () => this.onChange();
    channel.onclose = () => {
      if (this.conns.get(peer) === conn) this.conns.delete(peer);
      this.onChange();
    };
    channel.onmessage = (e) => {
      try {
        const m = JSON.parse(String(e.data)) as Message;
        if (m.type === "kot") {
          this.onMessage(m, peer);
          channel.send(JSON.stringify({ type: "ack", id: m.id }));
        }
      } catch {
        // not for us
      }
    };
  }

  private async offer(peer: string, role: LanRole) {
    const pc = new RTCPeerConnection({ iceServers: [] });
    const conn = this.track(peer, role, pc);
    this.wire(peer, conn, pc.createDataChannel("kitchen", { ordered: true }));
    await pc.setLocalDescription(await pc.createOffer());
    await gathered(pc);
    this.outbox.push({ to: peer, kind: "offer", payload: JSON.stringify(pc.localDescription) });
  }

  private async receive(from: string, kind: string, payload: string, peers: Array<{ peerId: string; role: LanRole }>) {
    const desc = JSON.parse(payload) as RTCSessionDescriptionInit;
    if (kind === "offer") {
      const pc = new RTCPeerConnection({ iceServers: [] });
      const role = peers.find((p) => p.peerId === from)?.role ?? "counter";
      const conn = this.track(from, role, pc);
      pc.ondatachannel = (e) => this.wire(from, conn, e.channel);
      await pc.setRemoteDescription(desc);
      await pc.setLocalDescription(await pc.createAnswer());
      await gathered(pc);
      this.outbox.push({ to: from, kind: "answer", payload: JSON.stringify(pc.localDescription) });
      // Answer at once rather than at the next check-in.
      setTimeout(() => this.poll(), 50);
    } else if (kind === "answer") {
      const c = this.conns.get(from);
      if (c && c.pc.signalingState === "have-local-offer") await c.pc.setRemoteDescription(desc);
    }
  }
}
