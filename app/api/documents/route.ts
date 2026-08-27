import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { getBucket } from "@/db/runtime";
import { authorizeWorkspace, requestedOrganization } from "@/db/permissions";
import { auditLogs, documents, documentVersions } from "@/db/schema";
import { consumeRateLimit, rateLimitedResponse } from "@/db/rate-limit";
import { clientAddress, sameOriginRequest } from "@/lib/security/request";
import {
  allowedDocumentExtensions,
  extensionOf,
  trustedMimeType,
  validateDocumentSignature,
} from "@/lib/security/file-upload";

export const dynamic = "force-dynamic";

const MAX_FILE_SIZE = 15 * 1024 * 1024;
const text = (value: FormDataEntryValue | null) => typeof value === "string" ? value.trim() : "";
const ownsDocument = (uploadedBy: string, user: { email: string; displayName: string }) => uploadedBy === user.email || uploadedBy === user.displayName;

function safeFileName(value: string) {
  return value.normalize("NFKD").replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/-+/g, "-").slice(-140) || "arquivo";
}

function documentError(event: string) {
  const incidentId = crypto.randomUUID();
  console.error(JSON.stringify({ level: "error", event, incidentId }));
  return Response.json({ error: "Não foi possível concluir a operação com o documento.", incidentId }, { status: 500 });
}

async function limitDocumentWrite(request: Request, organizationId: string, email: string) {
  return consumeRateLimit({
    action: "document-write",
    identity: `${organizationId}:${email}:${clientAddress(request)}`,
    limit: 20,
    windowSeconds: 10 * 60,
  });
}

export async function GET(request: Request) {
  try {
    await ensureSchema();
    const authorization = await authorizeWorkspace("documents:read", requestedOrganization(request));
    if (!authorization.allowed) return Response.json({ error: authorization.error }, { status: authorization.status });
    const user = authorization.user;
    const id = Number(new URL(request.url).searchParams.get("id"));
    const db = getDb();
    const organizationId = authorization.organization.id;
    if (!id) {
      const records = await db.select().from(documents).where(eq(documents.organizationId, organizationId)).orderBy(desc(documents.updatedAt));
      return Response.json({ documents: records.filter((record) => record.visibility !== "Privado" || ownsDocument(record.uploadedBy, user)) });
    }
    const record = (await db.select().from(documents).where(and(eq(documents.organizationId, organizationId), eq(documents.id, id))).limit(1))[0];
    if (!record || record.status === "Excluído" || (record.visibility === "Privado" && !ownsDocument(record.uploadedBy, user))) return Response.json({ error: "Documento não encontrado." }, { status: 404 });
    const object = await getBucket().get(record.objectKey);
    if (!object) return Response.json({ error: "Arquivo não encontrado no armazenamento." }, { status: 404 });
    return new Response(object.body, {
      headers: {
        "Content-Type": record.mimeType || "application/octet-stream",
        "Content-Length": String(record.size),
        "Content-Disposition": `attachment; filename="${safeFileName(record.fileName)}"`,
        "Cache-Control": "private, no-store",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "X-Content-Type-Options": "nosniff",
        "Cross-Origin-Resource-Policy": "same-origin",
      },
    });
  } catch {
    return documentError("document_read_failed");
  }
}

export async function POST(request: Request) {
  try {
    await ensureSchema();
    const authorization = await authorizeWorkspace("documents:write", requestedOrganization(request));
    if (!authorization.allowed) return Response.json({ error: authorization.error }, { status: authorization.status });
    if (!sameOriginRequest(request)) return Response.json({ error: "Origem da solicitação não permitida." }, { status: 403 });
    const user = authorization.user;
    const rateLimit = await limitDocumentWrite(request, authorization.organization.id, user.email);
    if (!rateLimit.allowed) return rateLimitedResponse(rateLimit);
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return Response.json({ error: "Selecione um arquivo." }, { status: 400 });
    const extension = extensionOf(file.name);
    if (!allowedDocumentExtensions.has(extension)) return Response.json({ error: "Formato não permitido. Use XLSX, XLS, CSV, PDF, DOCX ou imagem." }, { status: 415 });
    if (!file.size || file.size > MAX_FILE_SIZE) return Response.json({ error: "O arquivo deve ter até 15 MB." }, { status: 413 });
    const signature = new Uint8Array(await file.slice(0, 512).arrayBuffer());
    if (!validateDocumentSignature(extension, signature)) return Response.json({ error: "O conteúdo do arquivo não corresponde ao formato informado." }, { status: 415 });
    const mimeType = trustedMimeType(extension);
    const previewData = text(form.get("previewData"));
    if (previewData.length > 120_000) return Response.json({ error: "A prévia do arquivo ultrapassou o limite permitido." }, { status: 413 });
    const db = getDb();
    const organizationId = authorization.organization.id;
    const documentId = Number(text(form.get("documentId"))) || 0;
    const existing = documentId ? (await db.select().from(documents).where(and(eq(documents.organizationId, organizationId), eq(documents.id, documentId))).limit(1))[0] : null;
    if (documentId && !existing) return Response.json({ error: "Documento original não encontrado." }, { status: 404 });
    if (existing?.visibility === "Privado" && !ownsDocument(existing.uploadedBy, user)) return Response.json({ error: "Documento original não encontrado." }, { status: 404 });
    const version = existing ? existing.version + 1 : 1;
    const objectKey = `organizations/${organizationId}/documents/${existing?.id || "new"}/${crypto.randomUUID()}-v${version}-${safeFileName(file.name)}`;
    await getBucket().put(objectKey, file.stream(), { httpMetadata: { contentType: mimeType } });
    let record;
    let createdDocumentId: number | null = null;
    try {
      if (existing) {
        const results = await db.batch([
          db.update(documents).set({
            objectKey,
            fileName: file.name,
            mimeType,
            size: file.size,
            category: text(form.get("category")) || existing.category,
            description: text(form.get("description")),
            visibility: text(form.get("visibility")) || existing.visibility,
            linkedEntity: text(form.get("linkedEntity")),
            linkedRecordId: Number(text(form.get("linkedRecordId"))) || null,
            previewData,
            uploadedBy: user.email,
            version,
            status: "Disponível",
            updatedAt: new Date().toISOString(),
          }).where(and(eq(documents.organizationId, organizationId), eq(documents.id, documentId))).returning(),
          db.insert(documentVersions).values({ organizationId, documentId, objectKey, version, size: file.size, uploadedBy: user.email }),
          db.insert(auditLogs).values({ organizationId, actor: user.displayName, action: "versionou", entity: "documento", recordId: documentId, detail: `${file.name} salvo na versão ${version}.` }),
        ]);
        [record] = results[0];
      } else {
        [record] = await db.insert(documents).values({
          organizationId,
          objectKey,
          fileName: file.name,
          mimeType,
          size: file.size,
          category: text(form.get("category")) || "Geral",
          description: text(form.get("description")),
          visibility: text(form.get("visibility")) || "Equipe",
          linkedEntity: text(form.get("linkedEntity")),
          linkedRecordId: Number(text(form.get("linkedRecordId"))) || null,
          previewData,
          uploadedBy: user.email,
        }).returning();
        createdDocumentId = record.id;
        await db.batch([
          db.insert(documentVersions).values({ organizationId, documentId: record.id, objectKey, version, size: file.size, uploadedBy: user.email }),
          db.insert(auditLogs).values({ organizationId, actor: user.displayName, action: "enviou", entity: "documento", recordId: record.id, detail: `${file.name} salvo na versão ${version}.` }),
        ]);
      }
    } catch (error) {
      await getBucket().delete(objectKey).catch(() => undefined);
      if (createdDocumentId) {
        await db.delete(documents).where(and(eq(documents.organizationId, organizationId), eq(documents.id, createdDocumentId))).catch(() => undefined);
      }
      throw error;
    }
    return Response.json({ record }, { status: existing ? 200 : 201 });
  } catch {
    return documentError("document_upload_failed");
  }
}

export async function PATCH(request: Request) {
  try {
    await ensureSchema();
    const authorization = await authorizeWorkspace("documents:write", requestedOrganization(request));
    if (!authorization.allowed) return Response.json({ error: authorization.error }, { status: authorization.status });
    if (!sameOriginRequest(request)) return Response.json({ error: "Origem da solicitação não permitida." }, { status: 403 });
    const user = authorization.user;
    const payload = await request.json() as Record<string, unknown>;
    const id = Number(payload.id);
    if (!id) return Response.json({ error: "Documento inválido." }, { status: 400 });
    const db = getDb();
    const organizationId = authorization.organization.id;
    const current = (await db.select().from(documents).where(and(eq(documents.organizationId, organizationId), eq(documents.id, id))).limit(1))[0];
    if (!current || (current.visibility === "Privado" && !ownsDocument(current.uploadedBy, user))) return Response.json({ error: "Documento não encontrado." }, { status: 404 });
    const [record] = await db.update(documents).set({
      category: typeof payload.category === "string" ? payload.category.trim() : "Geral",
      description: typeof payload.description === "string" ? payload.description.trim() : "",
      visibility: payload.visibility === "Privado" ? "Privado" : "Equipe",
      linkedEntity: typeof payload.linkedEntity === "string" ? payload.linkedEntity.trim() : "",
      linkedRecordId: Number(payload.linkedRecordId) || null,
      updatedAt: new Date().toISOString(),
    }).where(and(eq(documents.organizationId, organizationId), eq(documents.id, id))).returning();
    await db.insert(auditLogs).values({ organizationId, actor: user.displayName, action: "atualizou", entity: "documento", recordId: id, detail: `Metadados de ${record.fileName} atualizados.` });
    return Response.json({ record });
  } catch {
    return documentError("document_update_failed");
  }
}

export async function DELETE(request: Request) {
  try {
    await ensureSchema();
    const authorization = await authorizeWorkspace("documents:delete", requestedOrganization(request));
    if (!authorization.allowed) return Response.json({ error: authorization.error }, { status: authorization.status });
    if (!sameOriginRequest(request)) return Response.json({ error: "Origem da solicitação não permitida." }, { status: 403 });
    const user = authorization.user;
    const payload = await request.json() as { id?: number; confirmed?: boolean };
    if (!payload.id || payload.confirmed !== true) return Response.json({ error: "Confirme explicitamente a exclusão do documento." }, { status: 400 });
    const db = getDb();
    const organizationId = authorization.organization.id;
    const record = (await db.select().from(documents).where(and(eq(documents.organizationId, organizationId), eq(documents.id, payload.id))).limit(1))[0];
    if (!record || (record.visibility === "Privado" && !ownsDocument(record.uploadedBy, user))) return Response.json({ error: "Documento não encontrado." }, { status: 404 });
    const versions = await db.select().from(documentVersions).where(and(eq(documentVersions.organizationId, organizationId), eq(documentVersions.documentId, record.id)));
    await Promise.all(Array.from(new Set([record.objectKey, ...versions.map((version) => version.objectKey)])).map((objectKey) => getBucket().delete(objectKey)));
    await db.batch([
      db.update(documents).set({ status: "Excluído", updatedAt: new Date().toISOString() }).where(and(eq(documents.organizationId, organizationId), eq(documents.id, record.id))),
      db.insert(auditLogs).values({ organizationId, actor: user.displayName, action: "excluiu", entity: "documento", recordId: record.id, detail: `${record.fileName} foi removido do armazenamento.` }),
    ]);
    return Response.json({ ok: true });
  } catch {
    return documentError("document_delete_failed");
  }
}
