import { requireChatGPTUser } from "../chatgpt-auth";
import OrganizationSelector from "./organization-selector";

export const dynamic = "force-dynamic";

export default async function SelectOrganizationPage() {
  await requireChatGPTUser("/select-organization");
  return <OrganizationSelector />;
}
