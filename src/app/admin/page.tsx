import { redirect } from "next/navigation";
import { getServices, getSessionUser, isAdmin } from "@/lib/server";
import { AdminConsole, type AdminSeed } from "@/components/admin-console";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin console" };

export default async function AdminPage() {
  const s = await getServices();
  const user = await getSessionUser(s);
  if (!user) redirect("/login");
  if (!isAdmin(user)) redirect("/dashboard");

  const seed: AdminSeed = {
    user: { email: user.email, role: user.role },
  };
  return <AdminConsole seed={seed} />;
}
