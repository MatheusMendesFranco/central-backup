import { requireChatGPTUser } from "../chatgpt-auth";
import ChangePasswordForm from "./change-password-form";

export const dynamic = "force-dynamic";

export default async function ChangePasswordPage() {
  const user = await requireChatGPTUser("/change-password");
  return <ChangePasswordForm temporary={Boolean(user.mustChangePassword)} />;
}
