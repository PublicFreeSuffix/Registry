/** routes/setup — first-run wizard surface (docs/PLAN.md §2.3). */

import type { App } from "../core/kernel";
import { requireSuperAdmin } from "../core/kernel";
import { ok, page } from "../core/response";
import { buildServices } from "../app";
import { SettingKeys, wizardStepSchema, type WizardStepInput } from "../modules/settings/service";
import { renderSetupPage } from "../pages";

async function json(c: { req: { json(): Promise<unknown> } }): Promise<unknown> {
  return c.req.json();
}

export function mountSetupRoutes(app: App): void {
  app.get("/setup", requireSuperAdmin, async (c) => {
    const s = await buildServices(c.env);
    const done = await s.settings.get(SettingKeys.wizardCompleted);
    const steps: string[] = done ? (JSON.parse(done) as string[]) : [];
    const brand = (await s.settings.get(SettingKeys.brandName)) ?? "Registry";
    return page(c, renderSetupPage({ brand, locale: c.get("locale"), steps }));
  });

  /** Gateway test connection must pass before the SEUS step can save (docs/PLAN.md §5). */
  app.post("/api/setup/step", requireSuperAdmin, async (c) => {
    const s = await buildServices(c.env);
    const input = wizardStepSchema.parse(await json(c)) as WizardStepInput;
    if (input.step === "seus" && input.gatewayUrl && input.gatewaySecret) {
      const probe = new (await import("../modules/gateway/client")).HttpGatewayClient({ url: input.gatewayUrl, secret: input.gatewaySecret });
      try {
        await probe.suffixCatalog(); // cheap read-only action as the test connection
      } catch {
        return ok(c, { ok: false, error: { code: "gateway_unreachable", message: "gateway test connection failed" } }, 400);
      }
    }
    const res = await s.settings.saveWizardStep(input, c.get("user")!.id);
    if (res.allDone) {
      // portal opens: seed the suffix catalog mirror immediately (cron keeps it fresh every 24h)
      try {
        await s.suffixes.syncFromCatalog();
      } catch {
        // fail-open: cron sync will retry; the wizard step itself already passed the probe
      }
    }
    await s.audit.record({ actorId: c.get("user")!.id, action: "setup.step", targetType: "settings", targetId: input.step, diff: res });
    return ok(c, res);
  });
}
