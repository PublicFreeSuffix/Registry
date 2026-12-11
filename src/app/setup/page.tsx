import { redirect } from "next/navigation";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getServices, getSessionUser, isAdmin } from "@/lib/server";
import { SetupWizard } from "@/components/setup-wizard";

export const dynamic = "force-dynamic";
export const metadata = { title: "First-run setup" };

export default async function SetupPage() {
  const s = await getServices();
  const user = await getSessionUser(s);
  if (!user) redirect("/login");
  if (!isAdmin(user)) redirect("/dashboard");

  const doneRaw = await s.settings.get("wizard.completed" as never);
  const steps: string[] = doneRaw ? (JSON.parse(doneRaw) as string[]) : [];
  if (steps.length >= 6) redirect("/"); // already completed

  return (
    <div className="space-y-5">
      <h1 className="text-[28px] font-bold tracking-tight">First-run setup</h1>
      <Card>
        <CardHeader>
          <CardDescription>The portal opens to visitors once every step is saved.</CardDescription>
        </CardHeader>
      </Card>
      <SetupWizard completed={steps} />
    </div>
  );
}
