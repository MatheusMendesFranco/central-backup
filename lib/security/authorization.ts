export const workspacePermissions = [
  "workspace:read",
  "commercial:read",
  "commercial:read_cost",
  "commercial:write",
  "commercial:delete",
  "pipeline:read",
  "pipeline:write",
  "calendar:read",
  "calendar:write",
  "documents:read",
  "documents:write",
  "documents:delete",
  "ai:read",
  "whatsapp:read",
  "whatsapp:write",
  "whatsapp:settings",
  "team:read",
  "team:write",
  "users:read",
  "users:write",
  "audit:read",
  "organizations:write",
  "settings:read",
  "settings:write",
] as const;

export type WorkspacePermission = (typeof workspacePermissions)[number];

const tenantAdministratorPermissions = workspacePermissions.filter(
  (permission) => permission !== "organizations:write",
);

export const rolePermissionProfiles: Record<string, readonly WorkspacePermission[] | "*"> = {
  "Super administrador": "*",
  "Proprietário": tenantAdministratorPermissions,
  "Administrador": tenantAdministratorPermissions,
  "Gestor": [
    "workspace:read",
    "commercial:read",
    "commercial:read_cost",
    "commercial:write",
    "commercial:delete",
    "pipeline:read",
    "pipeline:write",
    "calendar:read",
    "calendar:write",
    "documents:read",
    "documents:write",
    "documents:delete",
    "ai:read",
    "whatsapp:read",
    "whatsapp:write",
    "team:read",
    "team:write",
    "users:read",
    "audit:read",
    "settings:read",
  ],
  "Vendedor": [
    "workspace:read",
    "commercial:read",
    "commercial:write",
    "pipeline:read",
    "pipeline:write",
    "calendar:read",
    "calendar:write",
    "documents:read",
    "documents:write",
    "ai:read",
    "whatsapp:read",
    "whatsapp:write",
    "team:read",
    "settings:read",
  ],
  "Operador": [
    "workspace:read",
    "commercial:read",
    "commercial:write",
    "pipeline:read",
    "calendar:read",
    "calendar:write",
    "documents:read",
    "ai:read",
    "whatsapp:read",
    "whatsapp:write",
    "team:read",
    "settings:read",
  ],
  "Visualizador": [
    "workspace:read",
    "commercial:read",
    "pipeline:read",
    "calendar:read",
    "documents:read",
    "team:read",
    "settings:read",
  ],
};

const writeImpliesRead: Partial<Record<WorkspacePermission, readonly WorkspacePermission[]>> = {
  "commercial:read": ["commercial:write", "commercial:delete"],
  "pipeline:read": ["pipeline:write"],
  "calendar:read": ["calendar:write"],
  "documents:read": ["documents:write", "documents:delete"],
  "whatsapp:read": ["whatsapp:write", "whatsapp:settings"],
  "team:read": ["team:write"],
  "users:read": ["users:write"],
  "settings:read": ["settings:write"],
};

export function parseDeclaredPermissions(value: string): Set<string> {
  return new Set(value.split(",").map((item) => item.trim()).filter(Boolean));
}

export function canWorkspacePermission(input: {
  role: string;
  declared: string;
  permission: WorkspacePermission;
  platformAdmin?: boolean;
}): boolean {
  const { role, declared, permission, platformAdmin = false } = input;
  if (platformAdmin) return true;
  if (permission === "organizations:write") return false;

  const profile = rolePermissionProfiles[role] || rolePermissionProfiles.Visualizador;
  const withinRole = profile === "*" || profile.includes(permission);
  if (!withinRole) return false;

  const explicit = parseDeclaredPermissions(declared);
  if (explicit.has("*") || explicit.has(permission)) return true;
  if (writeImpliesRead[permission]?.some((candidate) => explicit.has(candidate))) return true;
  return false;
}

export function capabilitiesFor(input: {
  role: string;
  declared: string;
  platformAdmin?: boolean;
}): WorkspacePermission[] {
  return workspacePermissions.filter((permission) => canWorkspacePermission({ ...input, permission }));
}

export function permissionsForRole(role: string): string {
  const profile = rolePermissionProfiles[role];
  return profile === "*" ? "*" : (profile || rolePermissionProfiles.Visualizador).join(",");
}
