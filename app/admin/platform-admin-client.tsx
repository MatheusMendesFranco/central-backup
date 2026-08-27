"use client";

import { Activity, Building2, CheckCircle2, CircleAlert, DoorOpen, LoaderCircle, LogOut, Plus, Search, ShieldCheck, UserPlus, UsersRound } from "lucide-react";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

type Company = { id:string; name:string; slug:string; status:string; plan:string; ownerEmail:string; deploymentStage:string; suspendedAt:string; userCount:number; activeUserCount:number };
type Grant = { id:string; organizationId:string; organizationName:string; administratorEmail:string; reason:string; approvedBy:string; expiresAt:string; revokedAt:string; createdAt:string };
type Audit = { id:number; organizationId:string; actor:string; actorEmail:string; action:string; entity:string; createdAt:string };
type Payload = { administrator:{displayName:string;email:string}; stats:{total:number;active:number;suspended:number;deploying:number;activeSessions:number;failedLogins24h:number;pendingPasswordResets:number}; companies:Company[]; grants:Grant[]; audit:Audit[]; now:string };

const dateTime = (value:string) => value ? new Intl.DateTimeFormat("pt-BR",{dateStyle:"short",timeStyle:"short",timeZone:"America/Sao_Paulo"}).format(new Date(value)) : "—";

export default function PlatformAdminClient({ initialName }: { initialName: string }) {
  const router=useRouter();
  const [data,setData]=useState<Payload|null>(null);
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const [toast,setToast]=useState("");
  const [search,setSearch]=useState("");
  const [showCreate,setShowCreate]=useState(false);
  const [inviteCompany,setInviteCompany]=useState<Company|null>(null);
  const [invitationUrl,setInvitationUrl]=useState("");

  const load=useCallback(async()=>{try{const response=await fetch("/api/admin/platform",{cache:"no-store"});const result=await response.json() as Payload&{error?:string};if(!response.ok)throw new Error(result.error||"Não foi possível carregar a administração.");setData(result);setError("");}catch(reason){setError(reason instanceof Error?reason.message:"Não foi possível carregar a administração.");}finally{setLoading(false);}},[]);
  useEffect(()=>{const timer=window.setTimeout(()=>void load(),0);return()=>window.clearTimeout(timer);},[load]);
  useEffect(()=>{if(!toast)return;const timer=window.setTimeout(()=>setToast(""),4000);return()=>window.clearTimeout(timer);},[toast]);

  async function action(body:Record<string,unknown>){setSaving(true);try{const response=await fetch("/api/admin/platform",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});const result=await response.json().catch(()=>({})) as {error?:string;invitationUrl?:string;destination?:string};if(!response.ok)throw new Error(result.error||"A operação não foi concluída.");if(result.invitationUrl)setInvitationUrl(result.invitationUrl);if(result.destination){router.push(result.destination);return result;}await load();setToast("Operação concluída e registrada na auditoria.");return result;}catch(reason){setToast(reason instanceof Error?reason.message:"A operação não foi concluída.");return null;}finally{setSaving(false);}}
  async function createCompany(event:FormEvent<HTMLFormElement>){event.preventDefault();const values=Object.fromEntries(new FormData(event.currentTarget).entries());if(await action({action:"createOrganization",...values})){setShowCreate(false);event.currentTarget.reset();}}
  async function invite(event:FormEvent<HTMLFormElement>){event.preventDefault();if(!inviteCompany)return;const values=new FormData(event.currentTarget);await action({action:"inviteOrganizationAdministrator",organizationId:inviteCompany.id,email:values.get("email")});}
  const companies=useMemo(()=>{const query=search.trim().toLowerCase();return !query?(data?.companies||[]):(data?.companies||[]).filter(company=>`${company.name} ${company.slug} ${company.plan} ${company.status}`.toLowerCase().includes(query));},[data,search]);
  const activeGrants=(data?.grants||[]).filter(grant=>!grant.revokedAt&&grant.expiresAt>(data?.now||""));

  if(loading)return <div className="boot-screen"><div className="nexus-logo">N</div><LoaderCircle className="spin"/><p>Preparando administração da Nexus…</p></div>;
  return <main className="platform-admin-page">
    <header className="platform-admin-header"><div className="nexus-auth-brand"><span className="nexus-logo">N</span><div><strong>Nexus Soluções</strong><small>Administração global do Central CRM</small></div></div><div><span>{data?.administrator.displayName||initialName}</span><button aria-label="Sair" onClick={()=>void fetch("/api/auth/logout",{method:"POST"}).finally(()=>router.replace("/login"))}><LogOut size={18}/></button></div></header>
    <div className="platform-admin-content">
      <section className="platform-admin-intro"><div><span className="eyebrow">PAINEL MESTRE</span><h1>Operação da plataforma</h1><p>Empresas, acessos e saúde do SaaS sem exposição silenciosa aos dados dos clientes.</p></div><button className="primary-button" onClick={()=>setShowCreate(!showCreate)}><Plus size={18}/>Nova empresa</button></section>
      {error&&<div className="error-banner"><span>{error}</span><button onClick={()=>void load()}>Tentar novamente</button></div>}
      <section className="platform-stats">
        <article><Building2/><span>Empresas</span><strong>{data?.stats.total||0}</strong><small>{data?.stats.active||0} ativas</small></article>
        <article><CheckCircle2/><span>Em operação</span><strong>{data?.stats.active||0}</strong><small>{data?.stats.deploying||0} em implantação</small></article>
        <article><CircleAlert/><span>Suspensas</span><strong>{data?.stats.suspended||0}</strong><small>Acesso bloqueado</small></article>
        <article><Activity/><span>Sessões ativas</span><strong>{data?.stats.activeSessions||0}</strong><small>{data?.stats.failedLogins24h||0} falhas em 24h</small></article>
      </section>
      {showCreate&&<form className="panel platform-inline-form" onSubmit={createCompany}><div><span>NOVA ORGANIZAÇÃO</span><h2>Criar empresa</h2></div><label>Nome<input name="name" required minLength={2}/></label><label>Identificador<input name="slug" required pattern="[a-z0-9]+(?:-[a-z0-9]+)*" placeholder="empresa-exemplo"/></label><label>Plano<select name="plan"><option>Essencial</option><option>Profissional</option><option>Enterprise</option></select></label><button className="primary-button" disabled={saving}>Criar empresa</button></form>}
      <section className="panel platform-company-panel"><div className="panel-head"><div><span>EMPRESAS</span><h2>Ambientes cadastrados</h2></div><label className="platform-search"><Search size={17}/><input value={search} onChange={event=>setSearch(event.target.value)} placeholder="Buscar empresa…"/></label></div><div className="platform-company-list">{companies.map(company=><article key={company.id}><div className="company-avatar">{company.name.slice(0,1)}</div><div><strong>{company.name}</strong><span>{company.slug} · {company.plan}</span></div><div><strong>{company.activeUserCount||0}</strong><span>usuários ativos</span></div><span className={`platform-status ${company.status==="Ativa"?"active":"suspended"}`}>{company.status}</span><button className="secondary-button" onClick={()=>{setInviteCompany(company);setInvitationUrl("");}}><UserPlus size={16}/>Administrador</button><button className={company.status==="Ativa"?"danger-button":"secondary-button"} disabled={saving} onClick={()=>{const next=company.status==="Ativa"?"Suspensa":"Ativa";if(window.confirm(`${next==="Suspensa"?"Suspender":"Reativar"} ${company.name}?`))void action({action:"updateOrganizationStatus",organizationId:company.id,status:next,confirmed:true});}}>{company.status==="Ativa"?"Suspender":"Reativar"}</button></article>)}</div></section>
      <div className="platform-grid">
        <section className="panel"><div className="panel-head"><div><span>SUPORTE TEMPORÁRIO</span><h2>Acessos autorizados</h2></div><ShieldCheck size={20}/></div>{activeGrants.length?activeGrants.map(grant=><article className="grant-row" key={grant.id}><div><strong>{grant.organizationName}</strong><span>{grant.reason}</span><small>Aprovado por {grant.approvedBy} · até {dateTime(grant.expiresAt)}</small></div><button className="secondary-button" onClick={()=>void action({action:"enterOrganization",organizationId:grant.organizationId})}><DoorOpen size={16}/>Acessar</button></article>):<div className="platform-empty"><ShieldCheck size={22}/><p>Nenhuma autorização temporária ativa.</p></div>}</section>
        <section className="panel"><div className="panel-head"><div><span>SAÚDE</span><h2>Indicadores básicos</h2></div><Activity size={20}/></div><div className="health-list"><div><span>Banco e migrations</span><strong><i/>Operacional</strong></div><div><span>Recuperações pendentes</span><strong>{data?.stats.pendingPasswordResets||0}</strong></div><div><span>Falhas de login (24h)</span><strong>{data?.stats.failedLogins24h||0}</strong></div></div></section>
      </div>
      <section className="panel platform-audit"><div className="panel-head"><div><span>AUDITORIA</span><h2>Eventos recentes da plataforma</h2></div><UsersRound size={20}/></div><div>{(data?.audit||[]).map(event=><article key={event.id}><span>{dateTime(event.createdAt)}</span><strong>{event.action}</strong><span>{event.actor||event.actorEmail||"Sistema"}</span><code>{event.entity}</code></article>)}</div></section>
    </div>
    {inviteCompany&&<div className="modal-layer"><section className="modal-card platform-invite-modal"><header><div><span>ADMINISTRADOR DA EMPRESA</span><h2>{inviteCompany.name}</h2></div><button onClick={()=>setInviteCompany(null)}>×</button></header>{invitationUrl?<div className="platform-invite-result"><strong>Convite criado</strong><p>Copie este endereço agora; o token não será exibido novamente.</p><input readOnly value={invitationUrl}/><button className="primary-button" onClick={()=>void navigator.clipboard.writeText(invitationUrl)}>Copiar convite</button></div>:<form onSubmit={invite}><label>E-mail do administrador<input name="email" type="email" required autoFocus/></label><p>O administrador criará a própria senha ao aceitar o convite.</p><button className="primary-button" disabled={saving}>Gerar convite seguro</button></form>}</section></div>}
    {toast&&<div className="toast"><CheckCircle2 size={18}/><span>{toast}</span></div>}
  </main>;
}
