import { redirect } from "next/navigation";
import { getPlatformAdministrator } from "@/lib/security/platform-admin";
import PlatformAdminClient from "./platform-admin-client";

export const dynamic = "force-dynamic";

export default async function PlatformAdminPage() {
  const administrator = await getPlatformAdministrator();
  if (!administrator) redirect("/access-unavailable");
  return <PlatformAdminClient initialName={administrator.displayName} />;
}
