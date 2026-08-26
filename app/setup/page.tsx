import { redirect } from "next/navigation";
import { getAccessConfig } from "@/db/runtime";
import SetupForm from "./setup-form";

export const dynamic = "force-dynamic";

export default function SetupPage() {
  if (getAccessConfig().authMode !== "password") redirect("/");
  return <SetupForm />;
}
