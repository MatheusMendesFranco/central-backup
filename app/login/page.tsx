import { redirect } from "next/navigation";
import { chatGPTSignInPath, getChatGPTUser } from "../chatgpt-auth";
import { getAccessConfig } from "@/db/runtime";
import LoginForm from "./login-form";

export const dynamic = "force-dynamic";

function safeReturnTo(value: string | undefined): string {
  if (!value?.startsWith("/") || value.startsWith("//") || value.startsWith("/login") || value.startsWith("/setup")) return "/";
  return value;
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ return_to?: string }> }) {
  const returnTo = safeReturnTo((await searchParams).return_to);
  if (getAccessConfig().authMode !== "password") redirect(chatGPTSignInPath(returnTo));
  if (await getChatGPTUser()) redirect(returnTo);
  return <LoginForm returnTo={returnTo} />;
}
