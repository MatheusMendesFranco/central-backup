import { getRawDb } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { authorizeWorkspace, requestedOrganization } from "@/db/permissions";
import { toCentralDate } from "@/app/timezone";
import type { DashboardSummary } from "@/lib/contracts/command-center";

export const dynamic = "force-dynamic";

type LeadSummary = {
  newLeads: number;
  openOpportunities: number;
  openValue: number;
  weightedValue: number;
  wonOpportunities: number;
  lostOpportunities: number;
  overdueFollowups: number;
  todayFollowups: number;
  unassignedStage: number;
};

type SalesSummary = { monthlyRevenue: number; monthlySales: number; averageTicket: number };
type CountSummary = { count: number };

const number = (value: unknown) => Number(value || 0);

export async function GET(request: Request) {
  await ensureSchema();
  const authorization = await authorizeWorkspace("workspace:read", requestedOrganization(request));
  if (!authorization.allowed) return Response.json({ error: authorization.error }, { status: authorization.status });

  const permissions = new Set(authorization.capabilities);
  const commercial = permissions.has("commercial:read");
  const organizationId = authorization.organization.id;
  const today = toCentralDate();
  const monthStart = `${today.slice(0, 7)}-01`;
  const generatedAt = new Date().toISOString();
  const db = getRawDb();

  const emptyLeads: LeadSummary = { newLeads: 0, openOpportunities: 0, openValue: 0, weightedValue: 0, wonOpportunities: 0, lostOpportunities: 0, overdueFollowups: 0, todayFollowups: 0, unassignedStage: 0 };
  const [leadSummaryRaw, salesSummaryRaw, overdueTasksRaw, sentMessagesRaw, goalRaw, pipelineRaw, followupsRaw, tasksRaw, eventsRaw, activityRaw] = await Promise.all([
    commercial ? db.prepare(`
      SELECT
        sum(CASE WHEN substr(l.created_at, 1, 10) >= ? THEN 1 ELSE 0 END) AS newLeads,
        sum(CASE WHEN ps.outcome = 'open' THEN 1 ELSE 0 END) AS openOpportunities,
        sum(CASE WHEN ps.outcome = 'open' THEN l.potential_value ELSE 0 END) AS openValue,
        sum(CASE WHEN ps.outcome = 'open' THEN l.potential_value * ps.probability / 100.0 ELSE 0 END) AS weightedValue,
        sum(CASE WHEN ps.outcome = 'won' THEN 1 ELSE 0 END) AS wonOpportunities,
        sum(CASE WHEN ps.outcome = 'lost' THEN 1 ELSE 0 END) AS lostOpportunities,
        sum(CASE WHEN ps.outcome = 'open' AND l.next_followup <> '' AND l.next_followup < ? THEN 1 ELSE 0 END) AS overdueFollowups,
        sum(CASE WHEN ps.outcome = 'open' AND l.next_followup = ? THEN 1 ELSE 0 END) AS todayFollowups,
        sum(CASE WHEN l.pipeline_stage_id IS NULL THEN 1 ELSE 0 END) AS unassignedStage
      FROM leads l
      LEFT JOIN pipeline_stages ps ON ps.organization_id = l.organization_id AND ps.id = l.pipeline_stage_id
      WHERE l.organization_id = ?
    `).bind(monthStart, today, today, organizationId).first<LeadSummary>() : Promise.resolve(emptyLeads),
    commercial ? db.prepare(`
      SELECT coalesce(sum(final_value), 0) AS monthlyRevenue,
             count(*) AS monthlySales,
             coalesce(avg(final_value), 0) AS averageTicket
      FROM sales WHERE organization_id = ? AND status = 'Pago' AND date >= ?
    `).bind(organizationId, monthStart).first<SalesSummary>() : Promise.resolve({ monthlyRevenue: 0, monthlySales: 0, averageTicket: 0 }),
    commercial ? db.prepare("SELECT count(*) AS count FROM tasks WHERE organization_id = ? AND due_date <> '' AND due_date < ? AND status <> 'Concluída'").bind(organizationId, today).first<CountSummary>() : Promise.resolve({ count: 0 }),
    permissions.has("whatsapp:read") ? db.prepare("SELECT count(*) AS count FROM whatsapp_messages WHERE organization_id = ? AND direction = 'outbound' AND lower(status) IN ('enviada','sent','delivered','read') AND substr(sent_at, 1, 10) = ?").bind(organizationId, today).first<CountSummary>() : Promise.resolve({ count: 0 }),
    commercial ? db.prepare("SELECT revenue_target AS target FROM goals WHERE organization_id = ? AND period_type = 'Mensal' AND scope = 'Empresa' AND start_date <= ? AND (end_date = '' OR end_date >= ?) ORDER BY updated_at DESC LIMIT 1").bind(organizationId, today, today).first<{ target: number }>() : Promise.resolve(null),
    permissions.has("pipeline:read") ? db.prepare(`
      SELECT ps.id, ps.name, ps.color, ps.position, ps.probability, ps.outcome,
             count(l.id) AS count,
             CASE WHEN ? THEN coalesce(sum(l.potential_value), 0) ELSE 0 END AS value,
             CASE WHEN ? THEN coalesce(sum(l.potential_value * ps.probability / 100.0), 0) ELSE 0 END AS weightedValue
      FROM pipeline_stages ps
      LEFT JOIN leads l ON l.organization_id = ps.organization_id AND l.pipeline_stage_id = ps.id
      WHERE ps.organization_id = ?
      GROUP BY ps.id, ps.name, ps.color, ps.position, ps.probability, ps.outcome
      ORDER BY ps.position ASC
    `).bind(commercial ? 1 : 0, commercial ? 1 : 0, organizationId).all() : Promise.resolve({ results: [] }),
    commercial ? db.prepare(`
      SELECT l.id, l.name, l.company, l.next_followup AS nextFollowup, l.potential_value AS potentialValue, ps.name AS stageName
      FROM leads l INNER JOIN pipeline_stages ps ON ps.organization_id = l.organization_id AND ps.id = l.pipeline_stage_id
      WHERE l.organization_id = ? AND ps.outcome = 'open' AND l.next_followup <> '' AND l.next_followup <= ?
      ORDER BY l.next_followup ASC, l.potential_value DESC LIMIT 6
    `).bind(organizationId, today).all() : Promise.resolve({ results: [] }),
    commercial ? db.prepare("SELECT id, title, due_date AS dueDate, priority, responsible FROM tasks WHERE organization_id = ? AND status <> 'Concluída' ORDER BY CASE WHEN due_date = '' THEN 1 ELSE 0 END, due_date ASC LIMIT 6").bind(organizationId).all() : Promise.resolve({ results: [] }),
    permissions.has("calendar:read") ? db.prepare(`
      SELECT id, title, start_at AS startAt, category FROM calendar_events
      WHERE organization_id = ? AND start_at >= ? AND status <> 'Cancelado'
        AND (visibility <> 'Privado' OR owner_id = ?)
      ORDER BY start_at ASC LIMIT 5
    `).bind(organizationId, generatedAt.slice(0, 16), authorization.member?.id || -1).all() : Promise.resolve({ results: [] }),
    permissions.has("audit:read") ? db.prepare("SELECT id, action, entity, detail, created_at AS createdAt FROM audit_logs WHERE organization_id = ? ORDER BY created_at DESC LIMIT 6").bind(organizationId).all() : Promise.resolve({ results: [] }),
  ]);

  const leads = leadSummaryRaw || emptyLeads;
  const sales = salesSummaryRaw || { monthlyRevenue: 0, monthlySales: 0, averageTicket: 0 };
  const closed = number(leads.wonOpportunities) + number(leads.lostOpportunities);
  const target = number(goalRaw?.target);
  const monthlyRevenue = number(sales.monthlyRevenue);
  const day = Number(today.slice(-2));
  const daysInMonth = new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0).getDate();

  const response: DashboardSummary = {
    period: { today, monthStart, generatedAt },
    metrics: {
      newLeads: number(leads.newLeads),
      openOpportunities: number(leads.openOpportunities),
      openValue: number(leads.openValue),
      weightedValue: number(leads.weightedValue),
      wonOpportunities: number(leads.wonOpportunities),
      lostOpportunities: number(leads.lostOpportunities),
      conversionRate: closed ? Math.round(number(leads.wonOpportunities) / closed * 100) : 0,
      monthlyRevenue,
      monthlySales: number(sales.monthlySales),
      averageTicket: number(sales.averageTicket),
      overdueTasks: number(overdueTasksRaw?.count),
      overdueFollowups: number(leads.overdueFollowups),
      todayFollowups: number(leads.todayFollowups),
      sentMessages: number(sentMessagesRaw?.count),
      unassignedStage: number(leads.unassignedStage),
    },
    goal: {
      target,
      progress: target ? Math.min(100, Math.round(monthlyRevenue / target * 100)) : 0,
      projection: day ? Math.round(monthlyRevenue / day * daysInMonth) : 0,
    },
    pipeline: (pipelineRaw.results || []).map((row: unknown) => {
      const item = row as Record<string, unknown>;
      const outcome = item.outcome === "won" || item.outcome === "lost" ? item.outcome : "open";
      return { id: number(item.id), name: String(item.name || ""), color: String(item.color || "#3478ff"), position: number(item.position), probability: number(item.probability), outcome, count: number(item.count), value: number(item.value), weightedValue: number(item.weightedValue) };
    }),
    attention: {
      followups: (followupsRaw.results || []) as DashboardSummary["attention"]["followups"],
      tasks: (tasksRaw.results || []) as DashboardSummary["attention"]["tasks"],
      events: (eventsRaw.results || []) as DashboardSummary["attention"]["events"],
      activity: (activityRaw.results || []) as DashboardSummary["attention"]["activity"],
    },
  };

  return Response.json(response, { headers: { "Cache-Control": "private, no-store" } });
}
