import { permissionsForRole, rolePermissionProfiles } from "./authorization.ts";

export const tenantRoles = ["Proprietário", "Administrador", "Gestor", "Vendedor", "Operador", "Visualizador"] as const;
export type TenantRole = (typeof tenantRoles)[number];

export function isTenantRole(value: string): value is TenantRole {
  return tenantRoles.includes(value as TenantRole) && Boolean(rolePermissionProfiles[value]);
}

export function isActiveAdministrator(role: string, status: string): boolean {
  return status === "Ativo" && (role === "Proprietário" || role === "Administrador");
}

export function validateTenantMembershipChange(input: {
  actorEmail: string;
  targetEmail: string;
  targetRole: string;
  targetStatus: string;
  ownerEmail: string;
  requestedRole: string;
  requestedStatus: string;
  activeAdministratorsWithoutTarget: number;
  platformAdministrator?: boolean;
}): { allowed: true; role: TenantRole; status: string; permissions: string } | { allowed: false; status: number; error: string } {
  const actorEmail = input.actorEmail.trim().toLowerCase();
  const targetEmail = input.targetEmail.trim().toLowerCase();
  const ownerEmail = input.ownerEmail.trim().toLowerCase();

  if (!isTenantRole(input.requestedRole)) return { allowed: false, status: 400, error: "Função de usuário inválida." };
  if (input.requestedStatus !== "Ativo" && input.requestedStatus !== "Inativo") return { allowed: false, status: 400, error: "Status de usuário inválido." };
  if ((input.targetRole === "Proprietário" && (input.requestedRole !== "Proprietário" || input.requestedStatus !== "Ativo")) || (input.requestedRole === "Proprietário" && input.targetRole !== "Proprietário")) {
    return { allowed: false, status: 409, error: "Use a transferência de propriedade para alterar o proprietário." };
  }
  if (!input.platformAdministrator && actorEmail === targetEmail && (input.requestedRole !== input.targetRole || input.requestedStatus !== input.targetStatus)) {
    return { allowed: false, status: 409, error: "Você não pode alterar sua própria função ou retirar o próprio acesso." };
  }
  if (targetEmail === ownerEmail && (input.requestedRole !== "Proprietário" || input.requestedStatus !== "Ativo")) {
    return { allowed: false, status: 409, error: "O proprietário deve permanecer ativo. Use a transferência de propriedade para substituí-lo." };
  }
  const targetRemainsAdministrator = isActiveAdministrator(input.requestedRole, input.requestedStatus);
  if (!targetRemainsAdministrator && input.activeAdministratorsWithoutTarget < 1) {
    return { allowed: false, status: 409, error: "A empresa precisa manter pelo menos um administrador ativo." };
  }
  return { allowed: true, role: input.requestedRole, status: input.requestedStatus, permissions: permissionsForRole(input.requestedRole) };
}
