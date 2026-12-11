/**
 * core/events/bus.ts — typed EventBus (docs/ARCHITECTURE.md §4): `emit`
 * enqueues synchronously; listeners run async via the injected runner
 * (`ctx.waitUntil` at runtime, plain Promise in tests). Listener failures are
 * logged only — fail-open, never block the main flow. Listeners must be
 * idempotent (event id = idempotency key).
 */

export interface Envelope<E extends { type: string; payload: unknown }> {
  id: string;
  type: E["type"];
  payload: E["payload"];
  occurredAt: number;
}

type Listener = (envelope: { id: string; type: string; payload: unknown; occurredAt: number }) => Promise<void> | void;

export class EventBus {
  private listeners = new Map<string, Listener[]>();
  private runner: (p: Promise<void>) => void;

  constructor(runner?: (p: Promise<void>) => void) {
    this.runner = runner ?? ((p) => void p.catch(() => {}));
  }

  /** Swap the async runner (Workers runtime passes `ctx.waitUntil`). */
  setRunner(runner: (p: Promise<void>) => void): void {
    this.runner = runner;
  }

  on(type: string, handler: Listener): void {
    const list = this.listeners.get(type) ?? [];
    list.push(handler);
    this.listeners.set(type, list);
  }

  emit(type: string, payload: unknown, id = crypto.randomUUID()): void {
    const envelope = { id, type, payload, occurredAt: Date.now() };
    for (const handler of this.listeners.get(type) ?? []) {
      this.runner(
        Promise.resolve()
          .then(() => handler(envelope))
          .catch((err) => console.error(`[bus] listener failed for ${type}:`, err)),
      );
    }
  }

  /** Await all dispatches — test convenience (runtime is fire-and-forget). */
  async flush(): Promise<void> {
    await new Promise((r) => setTimeout(r, 0));
  }
}
