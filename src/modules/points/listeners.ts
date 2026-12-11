/**
 * modules/points/listeners — cross-module reactions as events (AGENTS.md
 * invariant #1): signup grant + mutual invite rewards post through the
 * ledger entry points with event-derived idempotency keys.
 */

import type { EventBus } from "../../core/events/bus";
import type { PointsService } from "./service";
import { PointsReason } from "./service";
import type { SettingsService } from "../settings/service";
import { SettingKeys } from "../settings/service";

export const DEFAULT_SIGNUP_GRANT = 100;
export const DEFAULT_INVITE_REWARD = 50;

export function registerPointsListeners(bus: EventBus, points: PointsService, settings: SettingsService): void {
  bus.on("user.registered", async (e) => {
    const p = e.payload as { userId: string };
    const amount = Number((await settings.get(SettingKeys.signupGrantPoints)) ?? DEFAULT_SIGNUP_GRANT);
    if (amount > 0) {
      await points.post({ userId: p.userId, delta: amount, reason: PointsReason.signupGrant, ref: `event:${e.id}`, idempotencyKey: `signup_grant:${p.userId}` });
      bus.emit("points.credited", { userId: p.userId, delta: amount, reason: PointsReason.signupGrant, ref: null });
    }
  });

  bus.on("invite.consumed", async (e) => {
    const p = e.payload as { inviterId: string | null; newUserId: string; inviteId: string };
    const inviterAmount = Number((await settings.get(SettingKeys.inviteRewardInviter)) ?? DEFAULT_INVITE_REWARD);
    const inviteeAmount = Number((await settings.get(SettingKeys.inviteRewardInvitee)) ?? DEFAULT_INVITE_REWARD);
    if (p.inviterId && inviterAmount > 0) {
      await points.post({ userId: p.inviterId, delta: inviterAmount, reason: PointsReason.inviteReward, ref: p.inviteId, idempotencyKey: `invite_reward:inviter:${p.inviteId}` });
      bus.emit("invite.reward.issued", { userId: p.inviterId, inviteId: p.inviteId, delta: inviterAmount, side: "inviter" });
    }
    if (inviteeAmount > 0) {
      await points.post({ userId: p.newUserId, delta: inviteeAmount, reason: PointsReason.inviteReward, ref: p.inviteId, idempotencyKey: `invite_reward:invitee:${p.inviteId}` });
      bus.emit("invite.reward.issued", { userId: p.newUserId, inviteId: p.inviteId, delta: inviteeAmount, side: "invitee" });
    }
  });
}
