"use client";

import {
  ArrowRight,
  Building2,
  Check,
  CircleAlert,
  CircleCheck,
  CircleX,
  Gauge,
  KeyRound,
  LoaderCircle,
  LockKeyhole,
  MessageCircle,
  Plus,
  Send,
  Settings2,
  ShieldCheck,
  Smartphone,
  UsersRound,
  X,
} from "lucide-react";
import { permissionsForRole } from "@/lib/security/authorization";
import type { WorkspacePermission } from "@/lib/security/authorization";
import Image from "next/image";
import { FormEvent, ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { tenantFetch } from "./tenant-fetch";

type ApiFn = (
  method: "POST" | "PATCH" | "DELETE",
  body: Record<string, unknown>,
  success: string,
  onResult?: (result: Record<string, unknown>) => void,
) => Promise<boolean>;

type Lead = {
  id: number;
  name: string;
  company: string;
  whatsapp: string;
  phone: string;
  email: string;
  productInterest: string;
  responsible: string;
  status: string;
  pipelineStageId: number | null;
  probability: number;
  potentialValue: number;
  nextFollowup: string;
  whatsappContactedAt: string;
  whatsappLastMessageAt: string;
  whatsappMessageCount: number;
};

type PipelineStage = {
  id: number;
  name: string;
  position: number;
  color: string;
  probability: number;
  outcome: string;
};

type WhatsAppConnection = {
  id: number;
  provider: string;
  displayName: string;
  phoneNumberId: string;
  businessAccountId: string;
  apiBaseUrl: string;
  status: string;
  hasSecret: boolean;
  lastCheckedAt: string;
  lastError: string;
};

type WhatsAppMessage = {
  id: number;
  leadId: number | null;
  direction: string;
  status: string;
  phone: string;
  body: string;
  providerMessageId: string;
  error: string;
  sentAt: string;
  createdAt: string;
};

type WhatsAppAutomationRule = {
  id:number; connectionId:number; enabled:boolean; createLead:boolean; createOpportunity:boolean; createFollowup:boolean;
  pipelineStageId:number|null; followupDelayMinutes:number; responsible:string; hasWebhookSecret:boolean; webhookUrl:string; lastEventAt:string; updatedAt:string;
};

type Organization = { id: string; name: string; slug: string; status: string; plan: string };
type OrganizationMember = {
  id: number;
  organizationId: string;
  userEmail: string;
  displayName: string;
  role: string;
  permissions: string;
  status: string;
  platformAdmin: boolean;
};

export type UpgradeWorkspaceData = {
  leads: Lead[];
  pipelineStages: PipelineStage[];
  whatsappConnections: WhatsAppConnection[];
  whatsappMessages: WhatsAppMessage[];
  currentOrganization: Organization;
  availableOrganizations: Organization[];
  organizations: Organization[];
  organizationMembers: OrganizationMember[];
  currentMembership: OrganizationMember;
  platformAdmin: boolean;
  capabilities: WorkspacePermission[];
};

const currency = (value: number) =>
  new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    maximumFractionDigits: 0,
  }).format(value || 0);

function SectionHeader({ eyebrow, title, text, actions }: { eyebrow: string; title: string; text: string; actions?: ReactNode }) {
  return (
    <div className="section-header">
      <div>
        <span className="eyebrow">{eyebrow}</span>
        <h1>{title}</h1>
        <p>{text}</p>
      </div>
      {actions && <div className="section-actions">{actions}</div>}
    </div>
  );
}

function Metric({ icon, label, value, detail }: { icon: ReactNode; label: string; value: string; detail: string }) {
  return (
    <article className="upgrade-metric panel">
      <div>{icon}</div>
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{detail}</small>
    </article>
  );
}

function MessageComposer({
  lead,
  connections,
  close,
  sent,
}: {
  lead: Lead;
  connections: WhatsAppConnection[];
  close: () => void;
  sent: () => Promise<void> | void;
}) {
  const activeConnections = connections.filter((item) => item.status !== "Inativa");
  const [connectionId, setConnectionId] = useState(String(activeConnections[0]?.id || ""));
  const [message, setMessage] = useState(`Olá, ${lead.name}! Tudo bem? Quero conversar sobre ${lead.productInterest || "nossa proposta"}.`);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!connectionId) {
      setError("Configure uma conexão do WhatsApp antes de enviar.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const response = await tenantFetch("/api/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leadId: lead.id, connectionId: Number(connectionId), body: message }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(result.error || "Não foi possível enviar a mensagem.");
      await sent();
      close();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível enviar a mensagem.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-layer" role="dialog" aria-modal="true">
      <button className="modal-scrim" onClick={close} />
      <div className="modal-card whatsapp-composer-modal">
        <header>
          <div>
            <span>WHATSAPP · CONTATO RASTREADO</span>
            <h2>Conversar com {lead.name}</h2>
          </div>
          <button onClick={close} aria-label="Fechar"><X size={20} /></button>
        </header>
        <form onSubmit={submit}>
          <div className="whatsapp-lead-summary">
            <div className="avatar">{lead.name.slice(0, 1)}</div>
            <div><strong>{lead.company || lead.name}</strong><span>{lead.whatsapp || lead.phone || "Sem número informado"}</span></div>
            <span className={lead.whatsappContactedAt ? "contacted" : "pending"}>{lead.whatsappContactedAt ? "Já contatado" : "Primeiro contato"}</span>
          </div>
          <label>Conexão<select value={connectionId} onChange={(event) => setConnectionId(event.target.value)} required><option value="">Selecione</option>{activeConnections.map((item) => <option key={item.id} value={item.id}>{item.displayName} · {item.provider === "meta_cloud" ? "Meta Cloud" : "Evolution"}</option>)}</select></label>
          <label>Mensagem<textarea value={message} onChange={(event) => setMessage(event.target.value)} maxLength={4096} required rows={6} /></label>
          {error && <div className="inline-error"><CircleAlert size={16} />{error}</div>}
          <div className="composer-security"><LockKeyhole size={15} />O envio e o resultado ficam vinculados a este lead e a esta empresa.</div>
          <footer><button type="button" className="secondary-button" onClick={close}>Cancelar</button><button className="primary-button" disabled={saving || !message.trim()}>{saving ? <LoaderCircle className="spin" size={17} /> : <Send size={17} />}Enviar mensagem</button></footer>
        </form>
      </div>
    </div>
  );
}

export function SalesFunnel({
  data,
  api,
  openLead,
  refresh,
}: {
  data: UpgradeWorkspaceData;
  api: ApiFn;
  openLead: () => void;
  refresh: () => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const [responsible, setResponsible] = useState("");
  const [composerLead, setComposerLead] = useState<Lead | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const stages = data.pipelineStages;
  const responsibles = Array.from(new Set(data.leads.map((lead) => lead.responsible).filter(Boolean)));
  const filtered = data.leads.filter((lead) => {
    const text = `${lead.name} ${lead.company} ${lead.productInterest}`.toLowerCase();
    return text.includes(query.toLowerCase()) && (!responsible || lead.responsible === responsible);
  });
  const open = data.leads.filter((lead) => !["Ganho", "Perdido"].includes(lead.status));
  const won = data.leads.filter((lead) => lead.status === "Ganho");
  const contacted = data.leads.filter((lead) => Boolean(lead.whatsappContactedAt));
  const weighted = open.reduce((sum, lead) => sum + lead.potentialValue * ((lead.probability || stages.find((stage) => stage.name === lead.status)?.probability || 0) / 100), 0);

  async function moveLead(leadId: number, stage: PipelineStage) {
    await api("PATCH", { entity: "lead", id: leadId, status: stage.name, pipelineStageId: stage.id }, `Oportunidade movida para ${stage.name}.`);
  }

  return (
    <>
      <SectionHeader eyebrow="FUNIL DE VENDAS" title="Pipeline comercial" text="Oportunidades da Base de Leads, valor ponderado e contatos pelo WhatsApp em uma única visão." actions={<><button className="secondary-button" onClick={() => setSettingsOpen(!settingsOpen)}><Settings2 size={16} />Etapas</button><button className="primary-button" onClick={openLead}><Plus size={17} />Nova oportunidade</button></>} />
      <div className="upgrade-metrics">
        <Metric icon={<Gauge size={19} />} label="Pipeline aberto" value={currency(open.reduce((sum, lead) => sum + lead.potentialValue, 0))} detail={`${open.length} oportunidades ativas`} />
        <Metric icon={<ArrowRight size={19} />} label="Previsão ponderada" value={currency(weighted)} detail="Valor × chance da etapa" />
        <Metric icon={<MessageCircle size={19} />} label="Contato WhatsApp" value={`${data.leads.length ? Math.round(contacted.length / data.leads.length * 100) : 0}%`} detail={`${contacted.length} de ${data.leads.length} leads`} />
        <Metric icon={<CircleCheck size={19} />} label="Conversão" value={`${data.leads.length ? Math.round(won.length / data.leads.length * 100) : 0}%`} detail={`${won.length} oportunidades ganhas`} />
      </div>

      <div className="pipeline-toolbar panel">
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar lead, empresa ou produto…" />
        <select value={responsible} onChange={(event) => setResponsible(event.target.value)}><option value="">Todos os responsáveis</option>{responsibles.map((name) => <option key={name}>{name}</option>)}</select>
        <span>{filtered.length} oportunidades exibidas</span>
      </div>

      {settingsOpen && <StageSettings stages={stages} api={api} />}

      <div className="advanced-kanban">
        {stages.map((stage) => {
          const stageLeads = filtered.filter((lead) => lead.status === stage.name || lead.pipelineStageId === stage.id);
          const value = stageLeads.reduce((sum, lead) => sum + lead.potentialValue, 0);
          return <section className="funnel-column" key={stage.id} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); const id = Number(event.dataTransfer.getData("text/lead-id")); if (id) void moveLead(id, stage); }}>
            <header style={{ "--stage-color": stage.color } as React.CSSProperties}>
              <div><i /><strong>{stage.name}</strong><span>{stageLeads.length}</span></div>
              <small>{currency(value)} · {stage.probability}%</small>
            </header>
            <div className="funnel-cards">
              {stageLeads.map((lead) => <article className="funnel-card" key={lead.id} draggable onDragStart={(event) => event.dataTransfer.setData("text/lead-id", String(lead.id))}>
                <div className="funnel-card-head"><div className="avatar small">{lead.name.slice(0, 1)}</div><div><strong>{lead.company || lead.name}</strong><span>{lead.company ? lead.name : lead.productInterest || "Oportunidade"}</span></div></div>
                <p>{lead.productInterest || "Produto ainda não definido"}</p>
                <div className="funnel-value"><strong>{currency(lead.potentialValue)}</strong><span>{lead.responsible || "Sem responsável"}</span></div>
                <div className="funnel-contact"><span className={lead.whatsappContactedAt ? "contacted" : "pending"}>{lead.whatsappContactedAt ? <Check size={13} /> : <CircleAlert size={13} />}{lead.whatsappContactedAt ? `${lead.whatsappMessageCount} mensagem(ns)` : "Aguardando contato"}</span><button disabled={!lead.whatsapp && !lead.phone} onClick={() => setComposerLead(lead)} aria-label={`Enviar WhatsApp para ${lead.name}`}><MessageCircle size={15} /></button></div>
              </article>)}
              {!stageLeads.length && <div className="funnel-empty">Arraste uma oportunidade para cá</div>}
            </div>
          </section>;
        })}
      </div>
      {composerLead && <MessageComposer lead={composerLead} connections={data.whatsappConnections} close={() => setComposerLead(null)} sent={refresh} />}
    </>
  );
}

function StageSettings({ stages, api }: { stages: PipelineStage[]; api: ApiFn }) {
  const [adding, setAdding] = useState(false);
  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    const ok = await api("POST", { entity: "pipelineStage", ...values }, "Nova etapa adicionada ao funil.");
    if (ok) setAdding(false);
  }
  return <article className="panel stage-settings"><div className="panel-head"><div><span>CONFIGURAÇÃO DO FUNIL</span><h2>Etapas e probabilidades</h2></div><button className="secondary-button" onClick={() => setAdding(!adding)}><Plus size={15} />Adicionar etapa</button></div><div className="stage-settings-list">{stages.map((stage) => <div key={stage.id}><input type="color" value={stage.color} onChange={(event) => void api("PATCH", { entity: "pipelineStage", id: stage.id, color: event.target.value }, "Cor da etapa atualizada.")} /><strong>{stage.name}</strong><label>Probabilidade <input type="number" min="0" max="100" defaultValue={stage.probability} onBlur={(event) => void api("PATCH", { entity: "pipelineStage", id: stage.id, probability: Number(event.target.value) }, "Probabilidade atualizada.")} />%</label><span>{stage.outcome === "won" ? "Ganha" : stage.outcome === "lost" ? "Perdida" : "Aberta"}</span></div>)}</div>{adding && <form className="stage-add-form" onSubmit={add}><input name="name" placeholder="Nome da nova etapa" required /><input name="color" type="color" defaultValue="#6d5dfc" /><input name="probability" type="number" min="0" max="100" defaultValue="50" /><select name="outcome" defaultValue="open"><option value="open">Aberta</option><option value="won">Ganha</option><option value="lost">Perdida</option></select><button className="primary-button"><Plus size={15} />Criar etapa</button></form>}</article>;
}

export function WhatsAppHub({ data, api, refresh }: { data: UpgradeWorkspaceData; api: ApiFn; refresh: () => Promise<void> }) {
  const [adding, setAdding] = useState(data.whatsappConnections.length === 0);
  const [composerLead, setComposerLead] = useState<Lead | null>(null);
  const [automationRules,setAutomationRules]=useState<WhatsAppAutomationRule[]>([]);
  const [automationConnection,setAutomationConnection]=useState<number>(()=>data.whatsappConnections.find(item=>item.provider==="evolution")?.id||0);
  const [automationMessage,setAutomationMessage]=useState("");
  const [webhookSecret,setWebhookSecret]=useState("");
  const [qrCode,setQrCode]=useState("");
  const [messageAlerts,setMessageAlerts]=useState(false);
  const alertCursor=useRef(new Date().toISOString());
  const audioContext=useRef<AudioContext|null>(null);
  const refreshRef=useRef(refresh);
  const messages = data.whatsappMessages;
  const sent = messages.filter((item) => ["enviada", "sent", "delivered", "read"].includes(item.status.toLowerCase()));
  const failed = messages.filter((item) => item.status.toLowerCase().startsWith("falh"));
  const pendingLeads = data.leads.filter((lead) => !lead.whatsappContactedAt && (lead.whatsapp || lead.phone));
  const leadMap = new Map(data.leads.map((lead) => [lead.id, lead]));
  const canConfigure=data.capabilities.includes("whatsapp:settings");
  const currentRule=automationRules.find(rule=>rule.connectionId===automationConnection);
  useEffect(()=>{refreshRef.current=refresh;},[refresh]);

  const loadAutomations=useCallback(async()=>{if(!canConfigure)return;const response=await tenantFetch("/api/v1/whatsapp/automations",{cache:"no-store"});const result=await response.json().catch(()=>({})) as {rules?:WhatsAppAutomationRule[];error?:string};if(response.ok)setAutomationRules(result.rules||[]);else setAutomationMessage(result.error||"Não foi possível carregar as automações.");},[canConfigure]);
  useEffect(()=>{const timer=window.setTimeout(()=>void loadAutomations(),0);return()=>window.clearTimeout(timer);},[loadAutomations]);
  useEffect(()=>{if(!messageAlerts)return;const timer=window.setInterval(async()=>{if(document.hidden)return;const response=await tenantFetch(`/api/v1/whatsapp/inbox?after=${encodeURIComponent(alertCursor.current)}`,{cache:"no-store"});if(!response.ok)return;const result=await response.json() as {events?:Array<{senderName:string}>;latestAt?:string};if(result.latestAt)alertCursor.current=result.latestAt;if(result.events?.length){const context=audioContext.current;if(context){const oscillator=context.createOscillator();const gain=context.createGain();oscillator.frequency.value=880;gain.gain.setValueAtTime(.08,context.currentTime);gain.gain.exponentialRampToValueAtTime(.001,context.currentTime+.22);oscillator.connect(gain);gain.connect(context.destination);oscillator.start();oscillator.stop(context.currentTime+.22);}setAutomationMessage(`${result.events.length} nova${result.events.length>1?"s":""} mensagem${result.events.length>1?"s":""} recebida${result.events.length>1?"s":""}.`);await refreshRef.current();}},5000);return()=>window.clearInterval(timer);},[messageAlerts]);
  async function toggleMessageAlerts(){if(!messageAlerts){audioContext.current=audioContext.current||new AudioContext();await audioContext.current.resume();alertCursor.current=new Date().toISOString();setAutomationMessage("Alertas sonoros ativados neste navegador.");}else{setAutomationMessage("Alertas sonoros pausados.");}setMessageAlerts(value=>!value);}
  async function saveAutomation(event:FormEvent<HTMLFormElement>){event.preventDefault();const values=new FormData(event.currentTarget);const response=await tenantFetch("/api/v1/whatsapp/automations",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({connectionId:automationConnection,enabled:values.get("enabled")==="on",createLead:values.get("createLead")==="on",createOpportunity:values.get("createOpportunity")==="on",createFollowup:values.get("createFollowup")==="on",pipelineStageId:Number(values.get("pipelineStageId"))||null,followupDelayMinutes:Number(values.get("followupDelayMinutes"))||60,responsible:values.get("responsible")})});const result=await response.json().catch(()=>({})) as {error?:string};setAutomationMessage(response.ok?"Automação salva e auditada.":result.error||"Não foi possível salvar.");if(response.ok)await loadAutomations();}
  async function automationAction(action:"rotateWebhookSecret"|"requestQrCode"){setWebhookSecret("");setQrCode("");const response=await tenantFetch("/api/v1/whatsapp/automations",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({connectionId:automationConnection,action})});const result=await response.json().catch(()=>({})) as {error?:string;webhookSecret?:string;qrCode?:string};if(!response.ok){setAutomationMessage(result.error||"A operação não foi concluída.");return;}if(result.webhookSecret){setWebhookSecret(result.webhookSecret);setAutomationMessage("Segredo gerado. Copie agora: ele não será exibido novamente.");}if(result.qrCode){setQrCode(result.qrCode);setAutomationMessage("Leia o QR Code no WhatsApp para conectar a instância.");}}

  async function createConnection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    const ok = await api("POST", { entity: "whatsappConnection", ...values }, "Conexão do WhatsApp armazenada com segurança.");
    if (ok) setAdding(false);
  }

  return <>
    <SectionHeader eyebrow="WHATSAPP NO CRM" title="Central de conversas" text="Conecte a API oficial da Meta ou uma instância Evolution e acompanhe quem já foi contatado." actions={<div className="modal-actions"><button className="secondary-button" onClick={()=>void toggleMessageAlerts()}><MessageCircle size={16}/>{messageAlerts?"Pausar alertas":"Ativar alertas"}</button><button className="primary-button" onClick={() => setAdding(!adding)}><Plus size={17} />Nova conexão</button></div>} />
    <div className="upgrade-metrics">
      <Metric icon={<Smartphone size={19} />} label="Conexões" value={String(data.whatsappConnections.length)} detail={`${data.whatsappConnections.filter((item) => item.status !== "Inativa").length} disponíveis`} />
      <Metric icon={<Send size={19} />} label="Mensagens enviadas" value={String(sent.length)} detail="Registradas nesta empresa" />
      <Metric icon={<UsersRound size={19} />} label="Aguardando contato" value={String(pendingLeads.length)} detail="Leads com número disponível" />
      <Metric icon={<CircleX size={19} />} label="Falhas" value={String(failed.length)} detail="Envios que exigem atenção" />
    </div>
    {canConfigure&&data.whatsappConnections.some(item=>item.provider==="evolution"&&item.status!=="Inativa")&&<form key={`${automationConnection}-${currentRule?.updatedAt||"new"}`} className="panel whatsapp-connection-form" onSubmit={saveAutomation}><div className="panel-head"><div><span>AUTOMAÇÃO DE ENTRADA</span><h2>Webhook Evolution e criação automática</h2></div><Settings2 size={20}/></div><div className="form-grid"><label className="full">Conexão Evolution<select value={automationConnection} onChange={event=>{setAutomationConnection(Number(event.target.value));setWebhookSecret("");setQrCode("");}}>{data.whatsappConnections.filter(item=>item.provider==="evolution"&&item.status!=="Inativa").map(item=><option key={item.id} value={item.id}>{item.displayName} · {item.phoneNumberId}</option>)}</select></label><label><input name="enabled" type="checkbox" defaultChecked={currentRule?.enabled}/> Ativar gatilho de mensagens</label><label><input name="createLead" type="checkbox" defaultChecked={currentRule?.createLead??true}/> Criar na base de leads</label><label><input name="createOpportunity" type="checkbox" defaultChecked={currentRule?.createOpportunity}/> Criar no funil</label><label><input name="createFollowup" type="checkbox" defaultChecked={currentRule?.createFollowup}/> Criar follow-up</label><label>Etapa inicial<select name="pipelineStageId" defaultValue={currentRule?.pipelineStageId||""}><option value="">Primeira etapa ativa</option>{data.pipelineStages.map(stage=><option key={stage.id} value={stage.id}>{stage.name}</option>)}</select></label><label>Follow-up após (minutos)<input name="followupDelayMinutes" type="number" min="5" max="43200" defaultValue={currentRule?.followupDelayMinutes||60}/></label><label className="full">Responsável<input name="responsible" defaultValue={currentRule?.responsible||""} placeholder="Nome do responsável padrão"/></label></div><div className="connection-security"><ShieldCheck size={17}/><div><strong>Webhook autenticado e idempotente</strong><span>Mensagens repetidas não duplicam leads; cada evento é isolado pela empresa e registrado na auditoria.</span></div></div><div className="modal-actions"><button type="submit" className="primary-button">Salvar automação</button><button type="button" className="secondary-button" onClick={()=>void automationAction("rotateWebhookSecret")}>Gerar segredo</button><button type="button" className="secondary-button" onClick={()=>void automationAction("requestQrCode")}><Smartphone size={16}/>Ler QR Code</button></div>{currentRule?.webhookUrl&&<label className="full">URL do webhook<input readOnly value={currentRule.webhookUrl}/></label>}{webhookSecret&&<label className="full">Segredo exibido uma única vez<input readOnly value={webhookSecret} onFocus={event=>event.currentTarget.select()}/></label>}{qrCode&&<div className="connection-security"><Image unoptimized src={qrCode} width={220} height={220} alt="QR Code para conectar o WhatsApp"/><div><strong>Escaneie no WhatsApp</strong><span>Feche esta tela depois da conexão.</span></div></div>}{automationMessage&&<p className="auth-security-note">{automationMessage}</p>}</form>}
    {adding && <form className="panel whatsapp-connection-form" onSubmit={createConnection}><div className="panel-head"><div><span>NOVA CONEXÃO</span><h2>Credenciais do provedor</h2></div><ShieldCheck size={20} /></div><div className="form-grid"><label>Provedor<select name="provider" defaultValue="meta_cloud"><option value="meta_cloud">Meta WhatsApp Cloud API</option><option value="evolution">Evolution API</option></select></label><label>Nome da conexão<input name="displayName" defaultValue="WhatsApp principal" required /></label><label>ID do telefone / instância<input name="phoneNumberId" placeholder="Phone Number ID ou nome da instância" required /></label><label>ID da conta comercial<input name="businessAccountId" placeholder="Opcional para Evolution" /></label><label className="full">URL base da API<input name="apiBaseUrl" placeholder="Meta usa o endereço oficial por padrão" /></label><label className="full">Token / API key<input name="token" type="password" autoComplete="new-password" required /></label></div><div className="connection-security"><KeyRound size={17} /><div><strong>Segredo criptografado no servidor</strong><span>O token não volta para o navegador e é separado por empresa.</span></div></div><button className="primary-button"><ShieldCheck size={16} />Salvar conexão</button></form>}
    <div className="whatsapp-layout">
      <section className="panel connection-list"><div className="panel-head"><div><span>CANAIS</span><h2>Conexões configuradas</h2></div></div>{data.whatsappConnections.length ? data.whatsappConnections.map((connection) => <article key={connection.id}><div className="connection-icon"><MessageCircle size={20} /></div><div><strong>{connection.displayName}</strong><span>{connection.provider === "meta_cloud" ? "Meta Cloud API" : "Evolution API"} · {connection.phoneNumberId}</span>{connection.lastError && <small>{connection.lastError}</small>}</div><span className={connection.status === "Conectada" ? "online" : "configured"}><i />{connection.status}</span><button onClick={() => void api("DELETE", { entity: "whatsappConnection", id: connection.id }, "Conexão desativada.")}>Desativar</button></article>) : <div className="upgrade-empty"><MessageCircle size={25} /><strong>Nenhuma conexão ainda</strong><p>Cadastre um provedor para enviar mensagens dentro do CRM.</p></div>}</section>
      <section className="panel contact-queue"><div className="panel-head"><div><span>FILA DE PROSPECÇÃO</span><h2>Próximos contatos</h2></div><span>{pendingLeads.length}</span></div>{pendingLeads.slice(0, 8).map((lead) => <article key={lead.id}><div className="avatar small">{lead.name.slice(0, 1)}</div><div><strong>{lead.company || lead.name}</strong><span>{lead.whatsapp || lead.phone} · {lead.status}</span></div><button onClick={() => setComposerLead(lead)}><MessageCircle size={15} />Contatar</button></article>)}{!pendingLeads.length && <div className="upgrade-empty"><CircleCheck size={24} /><strong>Fila em dia</strong><p>Todos os leads com telefone já possuem contato registrado.</p></div>}</section>
    </div>
    <section className="panel message-history"><div className="panel-head"><div><span>RASTREABILIDADE</span><h2>Mensagens recentes</h2></div></div>{messages.length ? messages.slice(0, 20).map((message) => { const lead = message.leadId ? leadMap.get(message.leadId) : null; const isFailure = message.status.toLowerCase().startsWith("falh"); return <article key={message.id}><div className={isFailure ? "message-state failed" : "message-state sent"}>{isFailure ? <CircleX size={16} /> : <Check size={16} />}</div><div><strong>{lead?.company || lead?.name || message.phone}</strong><span>{message.body}</span>{message.error && <small>{message.error}</small>}</div><time>{new Date(message.createdAt).toLocaleString("pt-BR")}</time><b>{message.status}</b></article>; }) : <div className="upgrade-empty"><Send size={24} /><strong>Sem mensagens registradas</strong><p>Os envios feitos pelo CRM aparecerão aqui.</p></div>}</section>
    {composerLead && <MessageComposer lead={composerLead} connections={data.whatsappConnections} close={() => setComposerLead(null)} sent={refresh} />}
  </>;
}

const permissionProfiles = Object.fromEntries(
  ["Administrador", "Gestor", "Vendedor", "Operador", "Visualizador"].map((role) => [role, permissionsForRole(role)]),
) as Record<string, string>;

type AdministrativeAccessGrant = { id:string; administratorEmail:string; reason:string; approvedBy:string; expiresAt:string; revokedAt:string };

function SupportAccessManager() {
  const [grants,setGrants]=useState<AdministrativeAccessGrant[]>([]);
  const [administrators,setAdministrators]=useState<{email:string;displayName:string}[]>([]);
  const [showForm,setShowForm]=useState(false);
  const [message,setMessage]=useState("");

  async function load(){const response=await tenantFetch("/api/administrative-access-grants",{cache:"no-store"});const result=await response.json().catch(()=>({})) as {grants?:AdministrativeAccessGrant[];platformAdministrators?:{email:string;displayName:string}[];error?:string};if(response.ok){setGrants(result.grants||[]);setAdministrators(result.platformAdministrators||[]);}else setMessage(result.error||"Não foi possível carregar os acessos de suporte.");}
  useEffect(()=>{const timer=window.setTimeout(()=>void load(),0);return()=>window.clearTimeout(timer);},[]);
  async function authorize(event:FormEvent<HTMLFormElement>){event.preventDefault();const values=Object.fromEntries(new FormData(event.currentTarget).entries());const response=await tenantFetch("/api/administrative-access-grants",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...values,hours:Number(values.hours),confirmed:true})});const result=await response.json().catch(()=>({})) as {error?:string};if(!response.ok){setMessage(result.error||"Não foi possível autorizar o suporte.");return;}setMessage("Acesso temporário autorizado e registrado na auditoria.");setShowForm(false);await load();}
  async function revoke(id:string){if(!window.confirm("Revogar este acesso administrativo agora?"))return;const response=await tenantFetch("/api/administrative-access-grants",{method:"DELETE",headers:{"Content-Type":"application/json"},body:JSON.stringify({id,confirmed:true})});if(response.ok){setMessage("Acesso revogado.");await load();}}
  const active=grants.filter(grant=>!grant.revokedAt);
  return <section className="panel support-access-manager"><div className="panel-head"><div><span>SUPORTE DA NEXUS</span><h2>Acessos administrativos temporários</h2></div><button className="secondary-button" onClick={()=>setShowForm(!showForm)}><ShieldCheck size={16}/>Autorizar suporte</button></div><p>A Nexus não acessa os dados desta empresa sem uma autorização identificada, limitada e auditada.</p>{showForm&&<form className="support-access-form" onSubmit={authorize}><label>Administrador<select name="administratorEmail" required>{administrators.map(item=><option key={item.email} value={item.email}>{item.displayName} · {item.email}</option>)}</select></label><label>Duração<select name="hours" defaultValue="1"><option value="1">1 hora</option><option value="4">4 horas</option><option value="8">8 horas</option><option value="24">24 horas</option></select></label><label className="full">Motivo<textarea name="reason" required minLength={10} maxLength={500} placeholder="Ex.: análise do chamado de integração nº 123"/></label><button className="primary-button">Confirmar autorização</button></form>}<div className="support-grant-list">{active.map(grant=><article key={grant.id}><div><strong>{grant.administratorEmail}</strong><span>{grant.reason}</span><small>Expira em {new Date(grant.expiresAt).toLocaleString("pt-BR")}</small></div><button className="danger-button" onClick={()=>void revoke(grant.id)}>Revogar</button></article>)}{!active.length&&<span className="support-empty">Nenhum acesso de suporte ativo.</span>}</div>{message&&<p className="auth-security-note">{message}</p>}</section>;
}

export function AdminConsole({ data, api, switchOrganization }: { data: UpgradeWorkspaceData; api: ApiFn; switchOrganization: (id: string) => void }) {
  const [newCompany, setNewCompany] = useState(false);
  const [newUser, setNewUser] = useState(false);
  const [invitationUrl, setInvitationUrl] = useState("");
  const [invitationError, setInvitationError] = useState("");
  const canManage = data.capabilities.includes("users:read");

  if (!canManage) return <div className="panel access-denied"><ShieldCheck size={30} /><h2>Área administrativa</h2><p>Seu perfil não possui permissão para administrar usuários desta empresa.</p></div>;

  async function createCompany(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    const ok = await api("POST", { entity: "organization", ...values }, "Empresa criada com funil e base isolados.");
    if (ok) setNewCompany(false);
  }

  async function createUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    const role = String(values.role || "Vendedor");
    const targetOrganizationId = String(values.organizationId || data.currentOrganization.id);
    const response = await tenantFetch("/api/invitations", { method: "POST", headers: { "Content-Type": "application/json", "x-central-organization-id": targetOrganizationId }, body: JSON.stringify({ email: values.email, role }) });
    const result = await response.json().catch(() => ({})) as { error?: string; invitation?: { invitationUrl?: string } };
    if (!response.ok || !result.invitation?.invitationUrl) {
      setInvitationError(result.error || "Não foi possível criar o convite.");
      return;
    }
    setInvitationError("");
    setInvitationUrl(result.invitation.invitationUrl);
    setNewUser(false);
  }

  return <>
    <SectionHeader eyebrow="ADMINISTRAÇÃO DA PLATAFORMA" title="Empresas, usuários e permissões" text="Cada empresa opera em um ambiente isolado. Um mesmo login só enxerga os espaços aos quais foi vinculado." actions={<><button className="secondary-button" onClick={() => setNewUser(!newUser)}><UsersRound size={16} />Novo usuário</button>{data.platformAdmin && <button className="primary-button" onClick={() => setNewCompany(!newCompany)}><Building2 size={16} />Nova empresa</button>}</>} />
    <div className="tenant-boundary panel"><ShieldCheck size={22} /><div><strong>Isolamento multiempresa ativo</strong><span>Leads, funil, mensagens, documentos, agenda e relatórios sempre carregam o identificador da empresa autenticada.</span></div><b>Tenant seguro</b></div>
    <SupportAccessManager />
    {newCompany && <form className="panel admin-inline-form" onSubmit={createCompany}><div><span>NOVA EMPRESA</span><h2>Criar ambiente independente</h2></div><label>Nome<input name="name" required placeholder="Ex.: Agência Horizonte" /></label><label>Identificador<input name="slug" required pattern="[a-z0-9-]{3,}" placeholder="agencia-horizonte" /></label><label>Plano<select name="plan"><option>Essencial</option><option>Profissional</option><option>Enterprise</option></select></label><button className="primary-button"><Plus size={16} />Criar empresa</button></form>}
    {newUser && <form className="panel admin-inline-form" onSubmit={createUser}><div><span>NOVO ACESSO</span><h2>Criar convite seguro</h2></div><label>E-mail do login<input name="email" type="email" required /></label>{data.platformAdmin && <label>Empresa<select name="organizationId" defaultValue={data.currentOrganization.id}>{data.organizations.map((organization) => <option key={organization.id} value={organization.id}>{organization.name}</option>)}</select></label>}<label>Perfil<select name="role" defaultValue="Vendedor"><option>Administrador</option><option>Gestor</option><option>Vendedor</option><option>Operador</option><option>Visualizador</option></select></label><button className="primary-button"><UsersRound size={16} />Gerar convite</button>{invitationError && <p className="form-error">{invitationError}</p>}</form>}
    {invitationUrl && <section className="panel invitation-result"><div><span>CONVITE CRIADO</span><h2>Envie este link ao destinatário</h2><p>O link expira em sete dias e só ativa o e-mail informado.</p></div><input readOnly value={invitationUrl} aria-label="Link do convite" /><button className="secondary-button" onClick={() => void navigator.clipboard.writeText(invitationUrl)}>Copiar link</button></section>}
    <div className="admin-grid">
      <section className="panel organization-admin"><div className="panel-head"><div><span>AMBIENTES</span><h2>Empresas</h2></div><span>{data.organizations.length}</span></div>{data.organizations.map((organization) => <article className={organization.id === data.currentOrganization.id ? "active" : ""} key={organization.id}><div className="company-icon"><Building2 size={18} /></div><div><strong>{organization.name}</strong><span>{organization.slug} · Plano {organization.plan}</span></div><b>{organization.status}</b>{organization.id !== data.currentOrganization.id ? <button onClick={() => switchOrganization(organization.id)}>Abrir</button> : <span className="current-company"><Check size={14} />Atual</span>}</article>)}</section>
      <section className="panel member-admin"><div className="panel-head"><div><span>CONTROLE DE ACESSO</span><h2>Usuários autorizados</h2></div><span>{data.organizationMembers.length}</span></div>{data.organizationMembers.map((member) => {const protectedAccess=member.platformAdmin||member.role==="Super administrador"||member.role==="Proprietário"||member.userEmail===data.currentMembership.userEmail;return <article key={member.id}><div className="avatar small">{member.displayName.slice(0, 1)}</div><div><strong>{member.displayName}</strong><span>{member.userEmail}{member.userEmail===data.currentMembership.userEmail?" · Você":""}{member.role==="Proprietário"?" · Protegido":""}</span></div><select value={member.role} disabled={protectedAccess} onChange={(event) => void api("PATCH", { entity: "organizationMember", id: member.id, role: event.target.value, permissions: permissionProfiles[event.target.value] }, "Perfil de acesso atualizado.")}>{member.role==="Proprietário"&&<option>Proprietário</option>}{member.role==="Super administrador"&&<option>Super administrador</option>}<option>Administrador</option><option>Gestor</option><option>Vendedor</option><option>Operador</option><option>Visualizador</option></select><button disabled={protectedAccess} className={member.status === "Ativo" ? "member-active" : "member-inactive"} onClick={() => void api("PATCH", { entity: "organizationMember", id: member.id, status: member.status === "Ativo" ? "Inativo" : "Ativo" }, `Usuário ${member.status === "Ativo" ? "suspenso" : "reativado"}.`)}>{member.status}</button></article>;})}</section>
    </div>
    <div className="access-profile-grid"><article className="panel"><Gauge size={19} /><strong>Vendedor</strong><p>Opera leads, funil, agenda e WhatsApp sem administrar empresas.</p></article><article className="panel"><UsersRound size={19} /><strong>Administrador</strong><p>Gerencia os usuários e configurações apenas da própria empresa.</p></article><article className="panel"><ShieldCheck size={19} /><strong>Super administrador</strong><p>Cria empresas, alterna ambientes e governa toda a plataforma.</p></article></div>
    <article className="panel supabase-ready"><div className="supabase-mark">S</div><div><span>PRÓXIMA INFRAESTRUTURA</span><h2>Preparado para Supabase em VPS</h2><p>O modelo já usa organização em todos os registros. A migração planejada adiciona Auth, PostgreSQL com RLS, Storage e políticas por empresa.</p></div><div className="readiness-list"><span><Check size={14} />IDs de organização</span><span><Check size={14} />Papéis e permissões</span><span><Check size={14} />Segredos fora do navegador</span></div></article>
  </>;
}
