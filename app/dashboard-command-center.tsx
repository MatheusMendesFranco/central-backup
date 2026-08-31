"use client";

import {
  ArrowUpRight,
  BellRing,
  Bot,
  BriefcaseBusiness,
  CalendarDays,
  ChartNoAxesCombined,
  ChevronRight,
  CircleDollarSign,
  Clock3,
  FileSpreadsheet,
  FolderOpen,
  Gauge,
  HandCoins,
  Import,
  LayoutDashboard,
  ListChecks,
  MessageCircle,
  Package,
  RefreshCw,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  Target,
  Upload,
  UserRoundPlus,
  UsersRound,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { DashboardSummary } from "@/lib/contracts/command-center";
import type { WorkspacePermission } from "@/lib/security/authorization";
import { CENTRAL_TIME_ZONE, formatCentralTimestamp } from "./timezone";

type ModalAction = "lead" | "sale" | "task";

type Props = {
  summary: DashboardSummary;
  user: string;
  organizationName: string;
  role: string;
  plan: string;
  capabilities: WorkspacePermission[];
  onNavigate: (section: string) => void;
  onCreate: (type: ModalAction) => void;
  onRefresh: () => void;
  refreshing: boolean;
};

type ModuleCard = {
  label: string;
  description: string;
  section: string;
  permission: WorkspacePermission;
  icon: LucideIcon;
  indicator: (summary: DashboardSummary) => string;
  status?: (summary: DashboardSummary) => string;
};

const money = (value: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(value || 0);
const moduleGroups: Array<{ title: string; cards: ModuleCard[] }> = [
  {
    title: "Comercial",
    cards: [
      { label: "Dashboard", description: "Indicadores e ritmo comercial", section: "Dashboard", permission: "commercial:read", icon: LayoutDashboard, indicator: (s) => `${s.metrics.conversionRate}% conversão` },
      { label: "Base de leads", description: "Importe, filtre e qualifique contatos", section: "Base de Leads", permission: "commercial:read", icon: FileSpreadsheet, indicator: (s) => `${s.metrics.newLeads} novos no mês` },
      { label: "Leads", description: "Contatos e oportunidades ativas", section: "Leads", permission: "commercial:read", icon: UsersRound, indicator: (s) => `${s.metrics.openOpportunities} abertas` },
      { label: "Pipeline", description: "Negociações por etapa do funil", section: "Pipeline", permission: "pipeline:read", icon: Gauge, indicator: (s) => money(s.metrics.weightedValue), status: (s) => s.metrics.unassignedStage ? `${s.metrics.unassignedStage} sem etapa` : "Funil organizado" },
      { label: "Negociações", description: "Novas negociações em funis configuráveis", section: "Negociações", permission: "pipeline:read", icon: BriefcaseBusiness, indicator: () => "Múltiplos funis", status: () => "Etapas e histórico próprios" },
      { label: "Vendas", description: "Receita, ticket e pagamentos", section: "Vendas", permission: "commercial:read", icon: HandCoins, indicator: (s) => money(s.metrics.monthlyRevenue) },
      { label: "Metas", description: "Progresso e projeção do período", section: "Metas", permission: "commercial:read", icon: Target, indicator: (s) => s.goal.target ? `${s.goal.progress}% da meta` : "Configure a meta" },
    ],
  },
  {
    title: "Relacionamento",
    cards: [
      { label: "WhatsApp", description: "Mensagens e conexões comerciais", section: "WhatsApp", permission: "whatsapp:read", icon: MessageCircle, indicator: (s) => `${s.metrics.sentMessages} enviadas hoje` },
      { label: "Follow-ups", description: "Próximos contatos e pendências", section: "Follow-ups", permission: "commercial:read", icon: RefreshCw, indicator: (s) => `${s.metrics.todayFollowups} para hoje`, status: (s) => s.metrics.overdueFollowups ? `${s.metrics.overdueFollowups} atrasados` : "Tudo em dia" },
      { label: "Clientes", description: "Carteira e histórico de relacionamento", section: "Clientes", permission: "commercial:read", icon: BriefcaseBusiness, indicator: (s) => `${s.metrics.wonOpportunities} ganhos` },
      { label: "Assistente IA", description: "Apoio seguro à operação comercial", section: "Assistente IA", permission: "ai:read", icon: Bot, indicator: () => "Assistente disponível" },
    ],
  },
  {
    title: "Produtividade e gestão",
    cards: [
      { label: "Tarefas", description: "Prioridades, responsáveis e prazos", section: "Tarefas", permission: "commercial:read", icon: ListChecks, indicator: (s) => `${s.metrics.overdueTasks} vencidas` },
      { label: "Calendário", description: "Eventos, reuniões e agenda", section: "Calendário", permission: "calendar:read", icon: CalendarDays, indicator: (s) => `${s.attention.events.length} próximos eventos` },
      { label: "Produtos e serviços", description: "Catálogo e ofertas comerciais", section: "Produtos", permission: "commercial:read", icon: Package, indicator: () => "Abrir catálogo" },
      { label: "Documentos", description: "Arquivos privados e versões", section: "Documentos", permission: "documents:read", icon: FolderOpen, indicator: () => "Abrir arquivos" },
      { label: "Relatórios", description: "Análises e exportações autorizadas", section: "Relatórios", permission: "commercial:read", icon: ChartNoAxesCombined, indicator: (s) => `${s.metrics.monthlySales} vendas no mês` },
      { label: "Configurações", description: "Empresa, preferências e integrações", section: "Configurações", permission: "settings:read", icon: Settings, indicator: () => "Personalizar operação" },
      { label: "Administração", description: "Usuários, papéis e segurança", section: "Administração", permission: "users:read", icon: ShieldCheck, indicator: () => "Gerenciar acessos" },
    ],
  },
];

export default function DashboardCommandCenter({ summary, user, organizationName, role, plan, capabilities, onNavigate, onCreate, onRefresh, refreshing }: Props) {
  const allowed = new Set(capabilities);
  const hour = Number(new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", hourCycle: "h23", timeZone: CENTRAL_TIME_ZONE }).format(new Date()));
  const greeting = hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";
  const firstName = user.trim().split(/\s+/)[0] || "time";
  const attentionCount = summary.metrics.overdueFollowups + summary.metrics.overdueTasks;
  const quickActions = [
    { label: "Adicionar lead", icon: UserRoundPlus, permission: "commercial:write" as const, action: () => onCreate("lead") },
    { label: "Criar oportunidade", icon: Gauge, permission: "commercial:write" as const, action: () => onCreate("lead") },
    { label: "Registrar venda", icon: CircleDollarSign, permission: "commercial:write" as const, action: () => onCreate("sale") },
    { label: "Criar tarefa", icon: ListChecks, permission: "commercial:write" as const, action: () => onCreate("task") },
    { label: "Agendar evento", icon: CalendarDays, permission: "calendar:write" as const, action: () => onNavigate("Calendário") },
    { label: "Importar leads", icon: Import, permission: "commercial:write" as const, action: () => onNavigate("Base de Leads") },
    { label: "Enviar mensagem", icon: Send, permission: "whatsapp:write" as const, action: () => onNavigate("WhatsApp") },
    { label: "Subir documento", icon: Upload, permission: "documents:write" as const, action: () => onNavigate("Documentos") },
  ].filter((action) => allowed.has(action.permission));

  return (
    <section className="command-center" aria-labelledby="command-center-title">
      <header className="command-hero circuit-surface">
        <div className="command-hero-copy">
          <span className="command-eyebrow"><Sparkles size={14} /> Central de comando</span>
          <h1 id="command-center-title">{greeting}, {firstName}.</h1>
          <p><strong>{organizationName}</strong> tem {attentionCount ? `${attentionCount} pendência${attentionCount === 1 ? "" : "s"} que merece${attentionCount === 1 ? "" : "m"} atenção agora` : "a operação em dia"}.</p>
          <div className="command-context">
            <span>{role}</span><i aria-hidden="true" /><span>Plano {plan}</span><i aria-hidden="true" /><span>{new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "2-digit", month: "long", timeZone: CENTRAL_TIME_ZONE }).format(new Date())}</span>
          </div>
        </div>
        <div className="command-hero-score" aria-label={`${summary.goal.progress}% da meta mensal`}>
          <div className="score-ring" style={{ "--score": `${summary.goal.progress * 3.6}deg` } as React.CSSProperties}><strong>{summary.goal.progress}%</strong><span>meta mensal</span></div>
          <button type="button" onClick={() => onNavigate("Metas")}>{summary.goal.target ? `${money(summary.metrics.monthlyRevenue)} de ${money(summary.goal.target)}` : "Definir meta"}<ChevronRight size={15} /></button>
        </div>
      </header>

      <div className="command-section-head">
        <div><span>PRÓXIMO PASSO</span><h2>Ações rápidas</h2></div>
        <button type="button" className="command-refresh" onClick={onRefresh} disabled={refreshing}><RefreshCw size={15} className={refreshing ? "spin" : ""} /> Atualizar indicadores</button>
      </div>
      <div className="quick-action-grid">
        {quickActions.map(({ label, icon: Icon, action }) => <button type="button" key={label} onClick={action}><span><Icon size={19} /></span><strong>{label}</strong><ChevronRight size={16} /></button>)}
      </div>

      <div className="command-metrics" aria-label="Indicadores principais">
        <article><span>Oportunidades abertas</span><strong>{summary.metrics.openOpportunities}</strong><small>{money(summary.metrics.openValue)} em potencial</small><Gauge size={20} /></article>
        <article><span>Valor ponderado</span><strong>{money(summary.metrics.weightedValue)}</strong><small>Probabilidade por etapa</small><ChartNoAxesCombined size={20} /></article>
        <article><span>Receita do mês</span><strong>{money(summary.metrics.monthlyRevenue)}</strong><small>{summary.metrics.monthlySales} vendas · ticket {money(summary.metrics.averageTicket)}</small><CircleDollarSign size={20} /></article>
        <article className={attentionCount ? "metric-attention" : "metric-positive"}><span>Pendências críticas</span><strong>{attentionCount}</strong><small>{summary.metrics.overdueFollowups} follow-ups · {summary.metrics.overdueTasks} tarefas</small><BellRing size={20} /></article>
      </div>

      <div className="command-dashboard-grid">
        <article className="command-panel pipeline-overview">
          <header><div><span>PIPELINE</span><h2>Distribuição das oportunidades</h2></div><button type="button" onClick={() => onNavigate("Pipeline")}>Abrir funil <ArrowUpRight size={15} /></button></header>
          {summary.pipeline.length ? <div className="stage-overview">
            {summary.pipeline.map((stage) => <button type="button" key={stage.id} onClick={() => onNavigate("Pipeline")} style={{ "--stage-color": stage.color } as React.CSSProperties}><i /><span><strong>{stage.name}</strong><small>{stage.probability}% de probabilidade · {stage.outcome === "won" ? "Ganho" : stage.outcome === "lost" ? "Perdido" : "Em aberto"}</small></span><b>{stage.count}</b><em>{money(stage.value)}</em></button>)}
          </div> : <div className="command-empty"><Gauge size={22} /><strong>Funil ainda sem etapas</strong><span>Configure as etapas para acompanhar as oportunidades.</span><button type="button" onClick={() => onNavigate("Pipeline")}>Configurar pipeline</button></div>}
        </article>

        <aside className="command-panel attention-panel">
          <header><div><span>FOCO DO DIA</span><h2>O que precisa de ação</h2></div><Clock3 size={19} /></header>
          {summary.attention.followups.length ? <div className="attention-list">{summary.attention.followups.slice(0, 4).map((item) => <button type="button" key={item.id} onClick={() => onNavigate("Follow-ups")}><span className={item.nextFollowup < summary.period.today ? "late" : "today"}>{item.nextFollowup < summary.period.today ? "Atrasado" : "Hoje"}</span><div><strong>{item.company || item.name}</strong><small>{item.stageName} · {money(item.potentialValue)}</small></div><ChevronRight size={15} /></button>)}</div> : <div className="command-empty compact"><RefreshCw size={20} /><strong>Follow-ups em dia</strong><span>Nenhum contato vencido ou previsto para hoje.</span></div>}
          <button type="button" className="panel-footer-action" onClick={() => onNavigate("Follow-ups")}>Ver agenda comercial <ChevronRight size={15} /></button>
        </aside>
      </div>

      {moduleGroups.map((group) => {
        const cards = group.cards.filter((card) => allowed.has(card.permission) && (card.section !== "Negociações" || allowed.has("commercial:read")));
        return cards.length ? <section className="module-section" key={group.title} aria-labelledby={`modules-${group.title.replaceAll(" ", "-")}`}>
          <div className="command-section-head"><div><span>MÓDULOS</span><h2 id={`modules-${group.title.replaceAll(" ", "-")}`}>{group.title}</h2></div></div>
          <div className="module-card-grid">{cards.map(({ label, description, section, icon: Icon, indicator, status }) => <button type="button" className="module-command-card" key={label} onClick={() => onNavigate(section)}><span className="module-icon"><Icon size={20} /></span><span className="module-copy"><strong>{label}</strong><small>{description}</small></span><span className="module-indicator"><b>{indicator(summary)}</b>{status && <small>{status(summary)}</small>}</span><ChevronRight className="module-arrow" size={17} /></button>)}</div>
        </section> : null;
      })}

      <footer className="command-generated"><ShieldCheck size={14} /> Indicadores calculados no servidor e isolados por empresa · atualizado {formatCentralTimestamp(summary.period.generatedAt, { hour: "2-digit", minute: "2-digit" })}</footer>
    </section>
  );
}
