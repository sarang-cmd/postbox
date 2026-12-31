import { redirect } from "next/navigation";
import { DashboardClient } from "@/components/dashboard/DashboardClient";
import { SiteFooter, SiteHeader } from "@/components/SiteHeader";
import { currentUser } from "@/lib/session";

export const metadata = { title: "Dashboard" };
export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await currentUser();
  if (!user) redirect("/signin?next=/dashboard");
  return (
    <>
      <SiteHeader user={{ email: user.email, name: user.name, image: user.image }} active="dashboard" />
      <main id="main">
        <DashboardClient />
      </main>
      <SiteFooter />
    </>
  );
}
