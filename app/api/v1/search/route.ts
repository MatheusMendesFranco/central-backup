import { getRawDb } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { authorizeWorkspace, requestedOrganization } from "@/db/permissions";
import { consumeRateLimit, rateLimitedResponse } from "@/db/rate-limit";
import { clientAddress } from "@/lib/security/request";
import type { GlobalSearchResult } from "@/lib/contracts/command-center";

export const dynamic = "force-dynamic";

const text = (value: unknown) => typeof value === "string" ? value.trim() : "";

export async function GET(request: Request) {
  await ensureSchema();
  const authorization = await authorizeWorkspace("workspace:read", requestedOrganization(request));
  if (!authorization.allowed) return Response.json({ error: authorization.error }, { status: authorization.status });

  const limit = await consumeRateLimit({
    action: "global-search",
    identity: `${authorization.organization.id}:${authorization.user.email}:${clientAddress(request)}`,
    limit: 60,
    windowSeconds: 60,
  });
  if (!limit.allowed) return rateLimitedResponse(limit);

  const query = text(new URL(request.url).searchParams.get("q")).slice(0, 64);
  if (query.length < 2) return Response.json({ results: [] }, { headers: { "Cache-Control": "private, no-store" } });
  const like = `%${query.replaceAll("%", "\\%").replaceAll("_", "\\_")}%`;
  const permissions = new Set(authorization.capabilities);
  const organizationId = authorization.organization.id;
  const db = getRawDb();
  const results: GlobalSearchResult[] = [];

  if (permissions.has("commercial:read")) {
    const [leads, base, products, sales] = await Promise.all([
      db.prepare("SELECT id, name, company, status FROM leads WHERE organization_id = ? AND (name LIKE ? ESCAPE '\\' OR company LIKE ? ESCAPE '\\') ORDER BY updated_at DESC LIMIT 3").bind(organizationId, like, like).all(),
      db.prepare("SELECT id, name, company, niche_name AS nicheName FROM imported_leads WHERE organization_id = ? AND (name LIKE ? ESCAPE '\\' OR company LIKE ? ESCAPE '\\') ORDER BY updated_at DESC LIMIT 3").bind(organizationId, like, like).all(),
      db.prepare("SELECT id, name, category FROM products WHERE organization_id = ? AND (name LIKE ? ESCAPE '\\' OR category LIKE ? ESCAPE '\\') ORDER BY updated_at DESC LIMIT 2").bind(organizationId, like, like).all(),
      db.prepare("SELECT id, client, product_name AS productName FROM sales WHERE organization_id = ? AND (client LIKE ? ESCAPE '\\' OR product_name LIKE ? ESCAPE '\\') ORDER BY date DESC LIMIT 2").bind(organizationId, like, like).all(),
    ]);
    for (const row of leads.results as Array<Record<string, unknown>>) results.push({ id: Number(row.id), type: "Lead", title: String(row.name), subtitle: String(row.company || row.status || "Oportunidade"), section: "Leads" });
    for (const row of base.results as Array<Record<string, unknown>>) results.push({ id: Number(row.id), type: "Base", title: String(row.company || row.name), subtitle: String(row.nicheName || "Lead importado"), section: "Base de Leads" });
    for (const row of products.results as Array<Record<string, unknown>>) results.push({ id: Number(row.id), type: "Produto", title: String(row.name), subtitle: String(row.category || "Catálogo"), section: "Produtos" });
    for (const row of sales.results as Array<Record<string, unknown>>) results.push({ id: Number(row.id), type: "Venda", title: String(row.client), subtitle: String(row.productName || "Venda"), section: "Vendas" });
  }

  if (permissions.has("documents:read") && results.length < 8) {
    const documents = await db.prepare(`
      SELECT id, file_name AS fileName, category FROM documents
      WHERE organization_id = ? AND status <> 'Excluído'
        AND file_name LIKE ? ESCAPE '\\'
        AND (visibility <> 'Privado' OR lower(uploaded_by) = lower(?))
      ORDER BY updated_at DESC LIMIT 2
    `).bind(organizationId, like, authorization.user.email).all();
    for (const row of documents.results as Array<Record<string, unknown>>) results.push({ id: Number(row.id), type: "Documento", title: String(row.fileName), subtitle: String(row.category || "Documento"), section: "Documentos" });
  }

  return Response.json({ results: results.slice(0, 8) }, { headers: { "Cache-Control": "private, no-store" } });
}
