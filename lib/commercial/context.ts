import type { getRawDb } from "@/db";
import type { WorkspacePermission } from "@/lib/security/authorization";
import { opaqueKey } from "@/lib/security/request";

export type CommercialContext = {
  db: ReturnType<typeof getRawDb>;
  organizationId: string;
  organizationStatus: string;
  membershipId: number;
  memberId: number | null;
  actorEmail: string;
  permissions: ReadonlySet<WorkspacePermission>;
};
export class CommercialError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) { super(message); this.status = status; this.code = code; }
}
export function requireCapability(ctx: CommercialContext, permission: WorkspacePermission) {
  if (ctx.organizationStatus !== "Ativa" || !ctx.membershipId || !ctx.permissions.has(permission)) {
    throw new CommercialError(403, "FORBIDDEN", "Seu perfil não possui permissão para esta ação.");
  }
}
export function fail(code: string, message: string, status = 400): never {
  throw new CommercialError(status, code, message);
}
export const text = (value: unknown, maximum = 160) => {
  if (typeof value !== "string" || value.trim().length > maximum) return fail("INVALID_TEXT", "Texto inválido ou muito longo.");
  return value.trim();
};
export function integer(value: unknown, minimum = 1, maximum = Number.MAX_SAFE_INTEGER) {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) return fail("INVALID_NUMBER", "Número fora do intervalo permitido.");
  return parsed;
}
export const optionalId = (value: unknown) => value === undefined || value === null || value === "" ? null : integer(value);
export type Query = { sql: string; args?: unknown[] };
export const query = (sql: string, ...args: unknown[]): Query => ({ sql, args });
export const statement = (ctx: CommercialContext, q: Query) => ctx.db.prepare(q.sql).bind(...(q.args ?? []));
export const rows = async <T>(ctx: CommercialContext, q: Query): Promise<T[]> => (await statement(ctx, q).all<T>()).results ?? [];
export const one = async <T>(ctx: CommercialContext, q: Query): Promise<T | null> => statement(ctx, q).first<T>();
export const audit = (ctx: CommercialContext, action: string, reference: string) => query(
  "INSERT INTO audit_logs (organization_id, actor, action, entity, detail) VALUES (?, ?, ?, 'commercial', ?)",
  ctx.organizationId, ctx.actorEmail, action, reference,
);

/** D1 batch is a transaction. A failing revision guard rolls back every statement. */
export async function atomic(ctx: CommercialContext, operation: string, guard: Query, writes: Query[], options?: {
  key: string; fingerprint: string; resultRef: string;
}) {
  const id = options ? await opaqueKey(ctx.organizationId, operation, options.key) : crypto.randomUUID();
  if (options) {
    const prior = await one<{ fingerprint: string; result_ref: string }>(ctx, query(
      "SELECT fingerprint, result_ref FROM commercial_commands WHERE id = ? AND organization_id = ?", id, ctx.organizationId,
    ));
    if (prior) {
      if (prior.fingerprint !== options.fingerprint) fail("IDEMPOTENCY_CONFLICT", "Esta chave já foi usada para outro conteúdo.", 409);
      return { replay: true, reference: prior.result_ref };
    }
  }
  try {
    await ctx.db.batch([
      statement(ctx, query(
        `INSERT INTO commercial_commands (id, organization_id, operation, fingerprint, result_ref, valid)
         SELECT ?, ?, ?, ?, ?, CASE WHEN (${guard.sql}) THEN 1 ELSE 0 END`,
        id, ctx.organizationId, operation, options?.fingerprint ?? "", options?.resultRef ?? "", ...(guard.args ?? []),
      )),
      ...writes.map(q => statement(ctx, q)),
    ]);
  } catch (error) {
    const message = String(error);
    if (options && message.includes("UNIQUE")) {
      const prior = await one<{ fingerprint: string; result_ref: string }>(ctx, query(
        "SELECT fingerprint, result_ref FROM commercial_commands WHERE id = ? AND organization_id = ?", id, ctx.organizationId,
      ));
      if (prior?.fingerprint === options.fingerprint) return { replay: true, reference: prior.result_ref };
    }
    if (/commercial_command_valid|UNIQUE|FOREIGN KEY/.test(message)) {
      fail("CONFLICT", "Os dados mudaram ou o vínculo é inválido. Atualize e tente novamente.", 409);
    }
    throw error;
  }
  return { replay: false, reference: options?.resultRef ?? "" };
}
