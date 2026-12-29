import type { LiveEvent } from '../shared/types.ts';

export type LiveSend = (event: LiveEvent) => void | Promise<void>;
export interface Unsubscribe {
  (): void;
  close(): void;
}

interface Connection {
  id: number;
  campaignId: string;
  userId: string;
  send: LiveSend;
  close?: () => void;
}

export interface LiveOptions {
  heartbeatMs?: number;
  maxPerUser?: number;
}

export class LiveHub {
  private readonly channels = new Map<string, Set<Connection>>();
  private readonly connections: Connection[] = [];
  private readonly heartbeatMs: number;
  private readonly maxPerUser: number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private nextId = 1;

  constructor(options: LiveOptions = {}) {
    this.heartbeatMs = options.heartbeatMs ?? 25_000;
    this.maxPerUser = options.maxPerUser ?? 8;
  }

  subscribe(
    campaignId: string,
    userId: string,
    send: LiveSend,
    close?: () => void,
  ): Unsubscribe {
    const closeFn = close ?? (send as LiveSend & { close?: () => void }).close;
    const connection: Connection = {
      id: this.nextId++,
      campaignId,
      userId,
      send,
      close: closeFn,
    };

    const sameUser = this.connections.filter((entry) => entry.userId === userId);
    while (sameUser.length >= this.maxPerUser) {
      const oldest = sameUser.shift();
      if (!oldest) break;
      this.drop(oldest);
      try {
        oldest.close?.();
      } catch {
        // La conexión ya estaba cerrada.
      }
    }

    let set = this.channels.get(campaignId);
    if (!set) {
      set = new Set();
      this.channels.set(campaignId, set);
    }
    set.add(connection);
    this.connections.push(connection);
    this.ensureTimer();

    let active = true;
    const unsubscribe = (() => {
      if (!active) return;
      active = false;
      this.drop(connection);
    }) as Unsubscribe;
    unsubscribe.close = unsubscribe;
    return unsubscribe;
  }

  disconnect(campaignId: string, userId: string): void {
    const set = this.channels.get(campaignId);
    if (!set) return;
    for (const connection of [...set]) {
      if (connection.userId !== userId) continue;
      this.drop(connection);
      try {
        connection.close?.();
      } catch {
        // La conexión ya estaba cerrada.
      }
    }
  }

  publish(campaignId: string, event: LiveEvent): void {
    const set = this.channels.get(campaignId);
    if (!set) return;
    for (const connection of [...set]) {
      try {
        const result = connection.send(event);
        if (result && typeof (result as Promise<void>).catch === 'function') {
          (result as Promise<void>).catch(() => this.drop(connection));
        }
      } catch {
        this.drop(connection);
      }
    }
  }

  private drop(connection: Connection): void {
    const set = this.channels.get(connection.campaignId);
    if (set) {
      set.delete(connection);
      if (set.size === 0) this.channels.delete(connection.campaignId);
    }
    const index = this.connections.indexOf(connection);
    if (index >= 0) this.connections.splice(index, 1);
    if (this.connections.length === 0) this.stopTimer();
  }

  private ensureTimer(): void {
    if (this.timer || this.heartbeatMs <= 0) return;
    this.timer = setInterval(() => {
      for (const campaignId of [...this.channels.keys()]) {
        this.publish(campaignId, { type: 'ping' });
      }
    }, this.heartbeatMs);
    if (typeof this.timer.unref === 'function') this.timer.unref();
  }

  private stopTimer(): void {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = null;
  }

  close(): void {
    this.stopTimer();
    for (const connection of [...this.connections]) this.drop(connection);
  }

  count(campaignId?: string): number {
    if (!campaignId) return this.connections.length;
    return this.channels.get(campaignId)?.size ?? 0;
  }

  conectado(campaignId: string, userId: string): boolean {
    const set = this.channels.get(campaignId);
    if (!set) return false;
    for (const connection of set) {
      if (connection.userId === userId) return true;
    }
    return false;
  }
}

export function createLive(options?: LiveOptions): LiveHub {
  return new LiveHub(options);
}
