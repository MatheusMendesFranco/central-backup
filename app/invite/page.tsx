import { requireChatGPTUser } from "../chatgpt-auth";
import InviteAcceptance from "./invite-acceptance";
import { getAccessConfig } from "@/db/runtime";

export const dynamic = "force-dynamic";

export default async function InvitePage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const params = await searchParams;
  const token = params.token?.trim() || "";
  const passwordAuth = getAccessConfig().authMode === "password";
  if (!passwordAuth) await requireChatGPTUser(token ? `/invite?token=${encodeURIComponent(token)}` : "/invite");
  return <InviteAcceptance token={token} passwordAuth={passwordAuth} />;
}
