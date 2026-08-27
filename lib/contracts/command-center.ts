import type { WorkspacePermission } from "@/lib/security/authorization";

export type CommandCenterOrganization = {
  id: string;
  name: string;
  slug: string;
  status: string;
  plan: string;
};

export type CommandCenterShell = {
  currentOrganization: CommandCenterOrganization;
  availableOrganizations: CommandCenterOrganization[];
  currentMembership: { id: number; role: string; status: string };
  capabilities: WorkspacePermission[];
  platformAdmin: boolean;
  temporaryAdministrativeAccess: { id: string; reason: string; expiresAt: string } | null;
  branding: {
    displayName: string;
    logoUrl: string;
    primaryColor: string;
    secondaryColor: string;
    theme: "dark" | "light";
  };
  regional: { currency: string; locale: string; timezone: string; dateFormat: string };
  syncedAt: string;
};

export type DashboardSummary = {
  period: { today: string; monthStart: string; generatedAt: string };
  metrics: {
    newLeads: number;
    openOpportunities: number;
    openValue: number;
    weightedValue: number;
    wonOpportunities: number;
    lostOpportunities: number;
    conversionRate: number;
    monthlyRevenue: number;
    monthlySales: number;
    averageTicket: number;
    overdueTasks: number;
    overdueFollowups: number;
    todayFollowups: number;
    sentMessages: number;
    unassignedStage: number;
  };
  goal: { target: number; progress: number; projection: number };
  pipeline: Array<{
    id: number;
    name: string;
    color: string;
    position: number;
    probability: number;
    outcome: "open" | "won" | "lost";
    count: number;
    value: number;
    weightedValue: number;
  }>;
  attention: {
    followups: Array<{ id: number; name: string; company: string; nextFollowup: string; potentialValue: number; stageName: string }>;
    tasks: Array<{ id: number; title: string; dueDate: string; priority: string; responsible: string }>;
    events: Array<{ id: number; title: string; startAt: string; category: string }>;
    activity: Array<{ id: number; action: string; entity: string; detail: string; createdAt: string }>;
  };
};

export type GlobalSearchResult = {
  id: number;
  type: "Lead" | "Base" | "Produto" | "Venda" | "Documento";
  title: string;
  subtitle: string;
  section: string;
};
