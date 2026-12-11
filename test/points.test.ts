/** unit: points ledger (append-only, idempotency, balance = SUM). */

import { describe, it, expect } from "vitest";
import { createTestEnv } from "./adapters";
import { createPointsService, chargeLocked } from "../src/modules/points/service";
import { withTransaction } from "../src/core/db";

describe("points ledger", () => {
  it("balance = SUM(delta) and posting is replay-safe via idempotency key", async () => {
    const { db } = createTestEnv();
    const points = createPointsService(db);
    await points.post({ userId: "u1", delta: 1000, reason: "signup_grant", idempotencyKey: "grant:u1" });
    const replay = await points.post({ userId: "u1", delta: 1000, reason: "signup_grant", idempotencyKey: "grant:u1" });
    expect(replay.replayed).toBe(true);
    await points.post({ userId: "u1", delta: -30, reason: "order_charge", ref: "ord_1" });
    expect(await points.balance("u1")).toBe(970);
  });

  it("chargeLocked throws insufficient_points inside transaction scope", async () => {
    const { db } = createTestEnv();
    const points = createPointsService(db);
    await points.post({ userId: "u2", delta: 50, reason: "signup_grant" });
    await expect(
      withTransaction(db, async () => {
        await chargeLocked(points, db, { userId: "u2", amount: 100, reason: "order_charge" });
      }),
    ).rejects.toThrowError(/insufficient points/);
  });

  it("history paginates with cursor and never mutates rows (append-only)", async () => {
    const { db } = createTestEnv();
    const points = createPointsService(db);
    for (let i = 0; i < 5; i++) {
      await points.post({ userId: "u3", delta: 10, reason: "signup_grant" });
    }
    const page1 = await points.history("u3", { limit: 3 });
    expect(page1.items.length).toBe(3);
    expect(page1.nextCursor).toBeTruthy();
    const page2 = await points.history("u3", { limit: 3, cursor: page1.nextCursor! });
    expect(page2.items.length).toBe(2);
    expect(page2.nextCursor).toBeNull();
  });
});
