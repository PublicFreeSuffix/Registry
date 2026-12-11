/**
 * modules/settings — settings single source (AGENTS.md invariant #9) +
 * Setup Wizard state. Brand/contact/abuse/forum/telegram/gateway keys are
 * always read through this module; no hardcoding, no scattered reads.
 */

import { eq } from "drizzle-orm";
import { z } from "zod";
import { settings } from "../../db/schema";
import { AppError } from "../../core/exceptions";
import type { DbLike } from "../../core/db";

/* ------------------------------- typed keys ------------------------------- */

export const SettingKeys = {
  brandName: "brand.name",
  brandCopyright: "brand.copyright",
  contactEmail: "contact.email",
  abuseEmail: "abuse.email",
  forumUrl: "links.forum",
  telegramUrl: "links.telegram",
  gatewayUrl: "gateway.url",
  gatewaySecret: "gateway.secret",
  gatewayCallbackSecret: "gateway.callbackSecret",
  wizardCompleted: "wizard.completed",
  seededAdmin: "admin.seededId",
  signupGrantPoints: "points.signupGrant",
  inviteRewardInviter: "points.inviteRewardInviter",
  inviteRewardInvitee: "points.inviteRewardInvitee",
  perUserCapDefault: "domains.perUserCapDefault",
  availabilityCacheSeconds: "cache.availabilitySeconds",
  whoisCacheSeconds: "cache.whoisSeconds",
} as const;

export type SettingKey = (typeof SettingKeys)[keyof typeof SettingKeys];

/* ---------------------------- setup wizard schema --------------------------- */

/**
 * First-run wizard (docs/PLAN.md §2.3): brand → contact → abuse → forum →
 * telegram → SEUS API. The gateway secret must be ≥32 chars; URLs must be
 * https (forum/telegram are optional but https-only).
 */
/**
 * Gateway URL must be https — except loopback http (127.0.0.1/localhost),
 * which exists solely for local full-chain debugging against a local SEUS dev.
 */
const isGatewayUrl = (u: string) =>
  u.startsWith("https://") || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(u);

export const wizardStepSchema = z.object({
  step: z.enum(["brand", "contact", "abuse", "forum", "telegram", "seus"]),
  brandName: z.string().trim().min(1).max(80).optional(),
  brandCopyright: z.string().trim().max(160).optional(),
  contactEmail: z.string().trim().email().max(320).optional(),
  abuseEmail: z.string().trim().email().max(320).optional(),
  forumUrl: z.string().trim().url().refine((u) => u.startsWith("https://")).optional().or(z.literal("")),
  telegramUrl: z.string().trim().url().refine((u) => u.startsWith("https://")).optional().or(z.literal("")),
  gatewayUrl: z.string().trim().url().refine(isGatewayUrl).optional(),
  gatewaySecret: z.string().trim().min(32).max(200).optional(),
  gatewayCallbackSecret: z.string().trim().min(32).max(200).optional(),
});

export type WizardStepInput = z.infer<typeof wizardStepSchema>;

const STEP_KEYS: Record<WizardStepInput["step"], SettingKey[]> = {
  brand: [SettingKeys.brandName, SettingKeys.brandCopyright],
  contact: [SettingKeys.contactEmail],
  abuse: [SettingKeys.abuseEmail],
  forum: [SettingKeys.forumUrl],
  telegram: [SettingKeys.telegramUrl],
  seus: [SettingKeys.gatewayUrl, SettingKeys.gatewaySecret, SettingKeys.gatewayCallbackSecret],
};

/** Setting key → wizard input field (explicit; no name-derivation tricks). */
const KEY_TO_FIELD: Record<SettingKey, keyof WizardStepInput> = {
  [SettingKeys.brandName]: "brandName",
  [SettingKeys.brandCopyright]: "brandCopyright",
  [SettingKeys.contactEmail]: "contactEmail",
  [SettingKeys.abuseEmail]: "abuseEmail",
  [SettingKeys.forumUrl]: "forumUrl",
  [SettingKeys.telegramUrl]: "telegramUrl",
  [SettingKeys.gatewayUrl]: "gatewayUrl",
  [SettingKeys.gatewaySecret]: "gatewaySecret",
  [SettingKeys.gatewayCallbackSecret]: "gatewayCallbackSecret",
  [SettingKeys.wizardCompleted]: "step",
  [SettingKeys.seededAdmin]: "step",
  [SettingKeys.signupGrantPoints]: "step",
  [SettingKeys.inviteRewardInviter]: "step",
  [SettingKeys.inviteRewardInvitee]: "step",
  [SettingKeys.perUserCapDefault]: "step",
  [SettingKeys.availabilityCacheSeconds]: "step",
  [SettingKeys.whoisCacheSeconds]: "step",
};

export interface SettingsService {
  /** typed read; returns null when unset */
  get(key: SettingKey): Promise<string | null>;
  getAll(keys: SettingKey[]): Promise<Record<string, string | null>>;
  set(key: SettingKey, value: string | null, updatedBy?: string | null): Promise<void>;
  /** wizard step write + completion tracking; returns remaining-step state */
  saveWizardStep(input: WizardStepInput, updatedBy: string): Promise<{ completedSteps: string[]; allDone: boolean }>;
  isWizardCompleted(): Promise<boolean>;
}

export function createSettingsService(db: DbLike): SettingsService {
  async function readRaw(key: string): Promise<string | null> {
    const [row] = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, key)).limit(1);
    return row ? (JSON.parse(row.value) as string) : null;
  }

  async function writeRaw(key: string, value: string | null, updatedBy?: string | null): Promise<void> {
    if (value === null) {
      await db.delete(settings).where(eq(settings.key, key));
      return;
    }
    await db
      .insert(settings)
      .values({ key, value: JSON.stringify(value), updatedBy: updatedBy ?? null, updatedAt: Date.now() })
      .onConflictDoUpdate({ target: settings.key, set: { value: JSON.stringify(value), updatedBy: updatedBy ?? null, updatedAt: Date.now() } });
  }

  return {
    async get(key) {
      return readRaw(key);
    },
    async getAll(keys) {
      const out: Record<string, string | null> = {};
      for (const k of keys) out[k] = await readRaw(k);
      return out;
    },
    async set(key, value, updatedBy) {
      await writeRaw(key, value, updatedBy);
    },
    async saveWizardStep(input, updatedBy) {
      for (const key of STEP_KEYS[input.step]) {
        const v = input[KEY_TO_FIELD[key]];
        if (v === undefined) continue;
        await writeRaw(key, typeof v === "string" && v === "" ? null : String(v), updatedBy);
      }
      // step completion marker: `wizard.completed` accumulates step names
      const done = await readRaw(SettingKeys.wizardCompleted);
      const completedSteps = new Set<string>(done ? (JSON.parse(done) as string[]) : []);
      completedSteps.add(input.step);
      const allDone = Object.keys(STEP_KEYS).every((s) => completedSteps.has(s));
      await writeRaw(SettingKeys.wizardCompleted, JSON.stringify([...completedSteps]), updatedBy);
      return { completedSteps: [...completedSteps], allDone };
    },
    async isWizardCompleted() {
      const done = await readRaw(SettingKeys.wizardCompleted);
      if (!done) return false;
      const steps = JSON.parse(done) as string[];
      return Object.keys(STEP_KEYS).every((s) => steps.includes(s));
    },
  };
}

/** Guard helper: throws setup_required until the wizard finished (index gate). */
export async function assertWizardCompleted(service: SettingsService): Promise<void> {
  if (!(await service.isWizardCompleted())) throw new AppError("setup_required", "first-run setup wizard not completed");
}
