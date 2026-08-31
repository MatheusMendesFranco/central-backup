"use client";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { ArrowDown, ArrowUp, Archive, Clock3, Gauge, History, Pencil, Plus, RefreshCw, Settings2, ShieldCheck } from "lucide-react";
import { formatMinor } from "@/db/money";
import { commercialApi, mutation, outcomeLabel, type Activity, type Configuration, type Deal, type Page, type Pipeline, type Stage, type Summary } from "./client";
import { DealForm, Dialog, PipelineForm, StageForm } from "./forms";

export default function Negotiations() {
  const [configuration,setConfiguration]=useState<Configuration|null>(null);
  const [selected,setSelected]=useState("");
  const [error,setError]=useState("");
  const [createOpen,setCreateOpen]=useState(false);
  const [refreshing,setRefreshing]=useState(false);
  const controller=useRef<AbortController|null>(null);
  const reload=useCallback(async(id?:string)=>{
    controller.current?.abort();const request=new AbortController();controller.current=request;setRefreshing(true);
    try {
      const data=await commercialApi<Configuration>("pipelines",{signal:request.signal});
      if(request.signal.aborted)return;
      setConfiguration(data);setError("");
      setSelected(current=>id||current||data.pipelines.find(p=>p.isDefault&&p.status==="active")?.id||data.pipelines[0]?.id||"");
    }catch(err){if(!request.signal.aborted)setError(err instanceof Error?err.message:"Não foi possível carregar os funis.");}
    finally{if(!request.signal.aborted)setRefreshing(false);}
  },[]);
  useEffect(()=>{const timer=setTimeout(()=>void reload(),0);return()=>{clearTimeout(timer);controller.current?.abort();};},[reload]);
  const pipeline=configuration?.pipelines.find(p=>p.id===selected);
  const allowed=(permission:string)=>Boolean(configuration?.capabilities.includes(permission));
  const read=allowed("commercial:read")&&allowed("pipeline:read");
  return <section className="negotiations" aria-labelledby="neg-title">
    <header className="neg-hero circuit-surface"><div><span className="command-eyebrow"><Gauge size={16}/>Núcleo comercial</span><h1 id="neg-title">Negociações</h1><p>Um funil para cada processo. Um próximo passo para cada oportunidade.</p></div><div className="neg-actions"><button type="button" onClick={()=>void reload()} disabled={refreshing}><RefreshCw size={16} className={refreshing?"spin":""}/>Atualizar</button>{(allowed("pipeline:write")&&allowed("settings:write"))&&<button type="button" className="primary-button" onClick={()=>setCreateOpen(true)}><Plus size={16}/>Novo funil</button>}</div></header>
    <p className="neg-scope"><ShieldCheck size={16}/>Os leads e indicadores anteriores continuam no Pipeline atual. Este módulo acompanha novas negociações, sem copiar ou alterar seus dados existentes.</p>
    {error&&<div role="alert" className="neg-error">{error} <button onClick={()=>void reload()}>Tentar novamente</button></div>}
    {!configuration&&!error&&<div className="neg-empty" role="status">Carregando os funis da empresa…</div>}
    {configuration&&!read&&<div className="neg-empty"><ShieldCheck/><h2>Acesso não autorizado</h2><p>Seu perfil precisa de leitura comercial e de pipeline para acessar negociações.</p></div>}
    {configuration&&read&&!pipeline&&<div className="neg-empty circuit-surface"><Gauge size={34}/><h2>Seu primeiro funil começa aqui</h2><p>Instale um modelo para seu segmento e personalize as etapas.</p>{(allowed("pipeline:write")&&allowed("settings:write"))?<button className="primary-button" onClick={()=>setCreateOpen(true)}>Criar primeiro funil</button>:<p>Peça ao administrador da empresa para configurar um funil.</p>}</div>}
    {configuration&&read&&pipeline&&<><div className="neg-toolbar"><label>Funil<select value={selected} onChange={e=>setSelected(e.target.value)} disabled={refreshing}>{configuration.pipelines.map(p=><option key={p.id} value={p.id}>{p.name}{p.isDefault?" · padrão":""}{p.status!=="active"?" · arquivado":""}</option>)}</select></label><span>{pipeline.description}</span></div><Board key={pipeline.id} pipeline={pipeline} configuration={configuration} reload={reload}/></>}
    {createOpen&&<PipelineForm onClose={()=>setCreateOpen(false)} onSaved={id=>{setCreateOpen(false);void reload(id);}}/>}
  </section>;
}

function Board({pipeline,configuration,reload}:{pipeline:Pipeline;configuration:Configuration;reload:(id?:string)=>Promise<void>}) {
  const [page,setPage]=useState<Page|null>(null),[summary,setSummary]=useState<Summary|null>(null);
  const [outcome,setOutcome]=useState("all"),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[stale,setStale]=useState(true);
  const [error,setError]=useState(""),[notice,setNotice]=useState("");
  const [settings,setSettings]=useState(false),[editingPipeline,setEditingPipeline]=useState(false);
  const [dealForm,setDealForm]=useState<Deal|"new"|null>(null),[stageForm,setStageForm]=useState<Stage|"new"|null>(null);
  const [archive,setArchive]=useState<Stage|"pipeline"|null>(null),[loss,setLoss]=useState<{deal:Deal;stage:Stage}|null>(null),[history,setHistory]=useState<Deal|null>(null);
  const requestRef=useRef<AbortController|null>(null),lock=useRef(false);
  const stages=pipeline.stages.filter(s=>s.status==="active");
  const canWrite=configuration.capabilities.includes("commercial:write")&&pipeline.status==="active";
  const canManage=configuration.capabilities.includes("pipeline:write")&&pipeline.status==="active";
  const load=useCallback(async(cursor?:number)=>{
    requestRef.current?.abort();const controller=new AbortController();requestRef.current=controller;setLoading(true);
    const params=new URLSearchParams({pipelineId:pipeline.id,outcome,limit:"50",...(cursor?{cursor:String(cursor)}:{})});
    try {
      const [next,totals]=await Promise.all([commercialApi<Page>(`opportunities?${params}`,{signal:controller.signal}),commercialApi<Summary>(`opportunities?view=summary&pipelineId=${encodeURIComponent(pipeline.id)}`,{signal:controller.signal})]);
      if(controller.signal.aborted)return;
      setPage(current=>cursor?{items:[...(current?.items||[]),...next.items.filter(d=>!current?.items.some(old=>old.id===d.id))],nextCursor:next.nextCursor}:next);
      setSummary(totals);setStale(false);setError("");
    }catch(err){if(!controller.signal.aborted){setError(err instanceof Error?err.message:"Falha ao carregar negociações.");setStale(true);}}
    finally{if(!controller.signal.aborted)setLoading(false);}
  },[pipeline.id,outcome]);
  useEffect(()=>{const timer=setTimeout(()=>void load(),0);return()=>{clearTimeout(timer);requestRef.current?.abort();};},[load,pipeline.version]);
  const disabled=busy||loading||stale;
  const canConfigure=canManage&&configuration.capabilities.includes("settings:write");
  const changed=()=>{setDealForm(null);setStageForm(null);setEditingPipeline(false);setNotice("Alteração salva.");void reload();};
  async function run(task:()=>Promise<unknown>,success="Alteração salva.") {
    if(lock.current)return false;lock.current=true;setBusy(true);setError("");
    try {await task();setNotice(success);await reload();return true;}
    catch(err){setError(err instanceof Error?err.message:"Não foi possível salvar.");return false;}
    finally{lock.current=false;setBusy(false);}
  }
  async function move(deal:Deal,stage:Stage,reason?:number) {
    if(disabled||!canManage||deal.stageId===stage.id)return;
    if(stage.outcome==="lost"&&!reason){setLoss({deal,stage});return;}
    const previous=page;
    setPage(current=>current?{...current,items:current.items.map(d=>d.id===deal.id?{...d,stageId:stage.id,outcome:stage.outcome}:d)}:current);
    const ok=await run(()=>mutation("opportunities","PATCH",{action:"move",id:deal.id,version:deal.version,toStageId:stage.id,lostReasonId:reason}),`Negociação movida para ${stage.name}.`);
    if(!ok){setPage(previous);void load();}else setLoss(null);
  }
  const totals=new Map<string,{amount:number;weighted:number}>();
  for(const metric of summary?.metrics||[]) {
    const stage=pipeline.stages.find(s=>s.id===metric.stageId);
    if(stage?.outcome!=="open")continue;
    const current=totals.get(metric.currency)||{amount:0,weighted:0};
    totals.set(metric.currency,{amount:current.amount+metric.amountMinor,weighted:current.weighted+metric.weightedMinor});
  }
  const counts=(kind:string)=>(summary?.metrics||[]).filter(m=>pipeline.stages.find(s=>s.id===m.stageId)?.outcome===kind).reduce((sum,m)=>sum+m.count,0);
  const totalClosed=counts("won")+counts("lost");
  return <>
    <div className="neg-metrics"><article><span>Em aberto</span><strong>{summary?counts("open"):"—"}</strong><small>Negociações neste funil</small></article><article><span>Potencial aberto</span>{totals.size?[...totals].map(([currency,value])=><strong key={currency}>{formatMinor(value.amount,currency)}</strong>):<strong>{summary?"Sem valores":"—"}</strong>}</article><article><span>Previsão ponderada</span>{totals.size?[...totals].map(([currency,value])=><strong key={currency}>{formatMinor(value.weighted,currency)}</strong>):<strong>{summary?"Sem valores":"—"}</strong>}<small>Sem somar moedas diferentes</small></article><article><span>Taxa de ganho</span><strong>{summary&&totalClosed?`${Math.round(counts("won")/totalClosed*100)}%`:"—"}</strong><small>{counts("won")} ganhas · {counts("lost")} perdidas</small></article></div>
    <div className="neg-toolbar"><label>Exibir<select value={outcome} disabled={busy||loading} onChange={e=>setOutcome(e.target.value)}><option value="all">Todas as negociações</option><option value="open">Em aberto</option><option value="won">Ganhas</option><option value="lost">Perdidas</option></select></label><div className="neg-actions">{canConfigure&&<button onClick={()=>setSettings(!settings)} aria-expanded={settings}><Settings2 size={16}/>{settings?"Fechar configuração":"Configurar etapas"}</button>}{canWrite&&<button className="primary-button" disabled={disabled} onClick={()=>setDealForm("new")}><Plus size={16}/>Nova negociação</button>}</div></div>
    {pipeline.status!=="active"&&<p className="neg-scope">Funil arquivado: o histórico continua disponível, sem novas alterações.</p>}
    {error&&<div role="alert" className="neg-error">{error}<button onClick={()=>void load()}>Atualizar dados</button></div>}
    {notice&&<p className="neg-notice" role="status">{notice}</p>}
    {settings&&canConfigure&&<section className="neg-settings" aria-label="Configuração do funil"><header><div><h2>Etapas de {pipeline.name}</h2><p>Arraste para reordenar ou use as setas. Arquivar preserva o histórico.</p></div><div className="neg-actions"><button disabled={disabled} onClick={()=>setEditingPipeline(true)}>Editar funil</button><button disabled={disabled} onClick={()=>setArchive("pipeline")}>Arquivar funil</button><button disabled={disabled} onClick={()=>setStageForm("new")}><Plus size={16}/>Nova etapa</button></div></header>
      {pipeline.stages.map((stage,index)=><div className={`neg-stage-setting ${stage.status!=="active"?"is-archived":""}`} key={stage.id} draggable={!disabled&&stage.status==="active"} onDragStart={e=>e.dataTransfer.setData("application/x-central-stage",String(stage.id))} onDragOver={e=>{if(e.dataTransfer.types.includes("application/x-central-stage"))e.preventDefault();}} onDrop={e=>{e.preventDefault();const source=pipeline.stages.find(s=>s.id===Number(e.dataTransfer.getData("application/x-central-stage")));if(source&&!disabled&&source.id!==stage.id)void run(()=>mutation("pipelines","PATCH",{action:"reorderStage",stageId:source.id,version:source.version,position:index}));}}>
        <i style={{background:stage.color}}/><div><strong>{stage.name}</strong><small>{outcomeLabel(stage.outcome)} · {stage.probability}% · {stage.slaDays?`${stage.slaDays} dias de prazo`:"Sem prazo"}{stage.status!=="active"?" · arquivada":""}</small></div><div className="neg-actions">{stage.status==="active"&&<><button disabled={disabled||index===0} aria-label={`Mover ${stage.name} para a esquerda`} onClick={()=>void run(()=>mutation("pipelines","PATCH",{action:"reorderStage",stageId:stage.id,version:stage.version,position:index-1}))}><ArrowUp size={16}/></button><button disabled={disabled||index===pipeline.stages.length-1} aria-label={`Mover ${stage.name} para a direita`} onClick={()=>void run(()=>mutation("pipelines","PATCH",{action:"reorderStage",stageId:stage.id,version:stage.version,position:index+1}))}><ArrowDown size={16}/></button><button disabled={disabled} aria-label={`Editar ${stage.name}`} onClick={()=>setStageForm(stage)}><Pencil size={16}/></button><button disabled={disabled} aria-label={`Arquivar ${stage.name}`} onClick={()=>setArchive(stage)}><Archive size={16}/></button></>}</div>
      </div>)}
    </section>}
    {summary?.stalled.length? <p className="neg-warning"><Clock3 size={16}/>{summary.stalled.length===10?"10 ou mais":summary.stalled.length} negociações ultrapassaram o prazo sugerido. Os cards sinalizam o atraso.</p>:null}
    <p className="neg-muted">Totais calculados no servidor. {page?.items.length||0} cards carregados{page?.nextCursor?" — há mais páginas abaixo":""}. {canManage?"Arraste um card ou use o seletor de etapa.":"Visualização do funil conforme suas permissões."}</p>
    {loading&&<p role="status" className="neg-notice">Carregando negociações…</p>}
    <div className="neg-board" role="region" aria-label="Quadro de negociações" tabIndex={0} aria-busy={loading||busy}>
      {stages.filter(s=>outcome==="all"||s.outcome===outcome).map(stage=>{
        const metrics=summary?.metrics.filter(m=>m.stageId===stage.id)||[];
        const cards=page?.items.filter(d=>d.stageId===stage.id&&(outcome==="all"||d.outcome===outcome))||[];
        return <section key={stage.id} className="neg-column" style={{"--neg-stage":stage.color} as CSSProperties} aria-label={stage.name} onDragOver={e=>{if(canManage&&!disabled&&e.dataTransfer.types.includes("application/x-central-deal"))e.preventDefault();}} onDrop={e=>{e.preventDefault();const d=page?.items.find(d=>d.id===Number(e.dataTransfer.getData("application/x-central-deal")));if(d)void move(d,stage);}}>
          <header><div><h2>{stage.name}</h2><b>{metrics.reduce((n,m)=>n+m.count,0)}</b></div><span>{outcomeLabel(stage.outcome)} · {stage.probability}%</span>{metrics.map(m=><small key={m.currency}>{formatMinor(m.amountMinor,m.currency)} <span>· pond. {formatMinor(m.weightedMinor,m.currency)}</span></small>)}</header>
          <div className="neg-column-cards">{cards.map(deal=>{
            const entered=Date.parse(deal.stageEnteredAt.endsWith("Z")?deal.stageEnteredAt:deal.stageEnteredAt.replace(" ","T")+"Z");
            const days=Math.max(0,Math.floor((Date.now()-entered)/86400000));
            const late=stage.outcome==="open"&&stage.slaDays>0&&days>stage.slaDays;
            return <article className={`neg-card ${late?"is-late":""}`} key={deal.id} draggable={canManage&&!disabled} onDragStart={e=>{e.dataTransfer.setData("application/x-central-deal",String(deal.id));e.dataTransfer.effectAllowed="move";}}>
              <h3>{deal.title}</h3><strong className="neg-card-value">{formatMinor(deal.amountMinor,deal.currency)}</strong><span className="neg-owner">{deal.ownerName||"Sem responsável"}</span><p><Clock3 size={13}/>{Number.isFinite(days)?`${days} dias na etapa`:"Data indisponível"}{late?" · prazo excedido":""}</p>{deal.expectedCloseDate&&<small>Fechamento previsto: {deal.expectedCloseDate.split("-").reverse().join("/")}</small>}
              {canManage&&<label className="neg-move-label">Mover para<select value={deal.stageId} disabled={disabled} onChange={e=>{const target=stages.find(s=>s.id===Number(e.target.value));if(target)void move(deal,target);}}>{stages.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
              <footer><button onClick={()=>setHistory(deal)}><History size={14}/>Histórico</button>{canWrite&&deal.outcome==="open"&&<button disabled={disabled} onClick={()=>setDealForm(deal)} aria-label={`Editar ${deal.title}`}><Pencil size={14}/>Editar</button>}</footer>
            </article>;
          })}{!cards.length&&!loading&&<div className="neg-column-empty">{metrics.some(m=>m.count)?"Há negociações nesta etapa em outras páginas.":"Nenhuma negociação nesta etapa."}</div>}</div>
        </section>;
      })}
    </div>
    {page?.nextCursor&&<div className="neg-more"><button disabled={disabled} onClick={()=>void load(page.nextCursor!)}>Carregar mais negociações</button></div>}
    {dealForm&&<DealForm pipeline={pipeline} configuration={configuration} deal={dealForm==="new"?undefined:dealForm} onClose={()=>setDealForm(null)} onSaved={changed}/>}
    {stageForm&&<StageForm pipeline={pipeline} stage={stageForm==="new"?undefined:stageForm} onClose={()=>setStageForm(null)} onSaved={changed}/>}
    {editingPipeline&&<PipelineForm pipeline={pipeline} onClose={()=>setEditingPipeline(false)} onSaved={changed}/>}
    {archive&&<ArchiveForm stage={archive==="pipeline"?undefined:archive} pipeline={pipeline} configuration={configuration} onClose={()=>setArchive(null)} onSaved={()=>{setArchive(null);changed();}}/>}
    {loss&&<Dialog title="Registrar perda" onClose={()=>setLoss(null)} busy={busy}><form onSubmit={(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();void move(loss.deal,loss.stage,Number(new FormData(e.currentTarget).get("reason")));}}><p>{loss.deal.title} será movida para {loss.stage.name}.</p><label>Motivo de perda<select name="reason" required><option value="">Selecione</option>{configuration.reasons.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label>{error&&<p className="neg-error" role="alert">{error}</p>}<footer><button type="button" disabled={busy} onClick={()=>setLoss(null)}>Cancelar</button><button className="primary-button" disabled={disabled}>Confirmar perda</button></footer></form></Dialog>}
    {history&&<HistoryDialog deal={history} onClose={()=>setHistory(null)}/>}
  </>;
}

function ArchiveForm({stage,pipeline,configuration,onClose,onSaved}:{stage?:Stage;pipeline:Pipeline;configuration:Configuration;onClose:()=>void;onSaved:()=>void}) {
  const [busy,setBusy]=useState(false),[error,setError]=useState(""),[destination,setDestination]=useState("");
  const target=pipeline.stages.find(s=>s.id===Number(destination));
  async function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();if(busy)return;setBusy(true);setError("");
    const form=new FormData(e.currentTarget);
    try {await mutation("pipelines","PATCH",{confirmed:form.get("confirmed")==="on",...(stage?{action:"archiveStage",stageId:stage.id,version:stage.version,destinationStageId:destination||undefined,lostReasonId:form.get("reason")||undefined}:{action:"archivePipeline",pipelineId:pipeline.id,version:pipeline.version})});onSaved();}
    catch(err){setError(err instanceof Error?err.message:"Falha ao arquivar.");}finally{setBusy(false);}
  }
  return <Dialog title={`Arquivar ${stage?"etapa":"funil"}`} onClose={onClose} busy={busy}><form onSubmit={submit}>
    <p><strong>{stage?.name||pipeline.name}</strong> ficará somente no histórico. Isso não exclui registros.</p>
    {stage?<><label>Destino das negociações<select value={destination} onChange={e=>setDestination(e.target.value)}><option value="">Sem destino (somente se a etapa estiver vazia)</option>{pipeline.stages.filter(s=>s.id!==stage.id&&s.status==="active").map(s=><option key={s.id} value={s.id}>{s.name} · {outcomeLabel(s.outcome)}</option>)}</select></label>{target?.outcome==="lost"&&<label>Motivo de perda<select name="reason" required><option value="">Selecione</option>{configuration.reasons.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label>}<p className="neg-warning">Todas as negociações da etapa serão movidas. Se o destino for ganho ou perda, elas serão encerradas com esse resultado. Os campos obrigatórios do destino precisam estar preenchidos.</p></>:<p className="neg-warning">Só é possível arquivar um funil sem negociações abertas.</p>}
    <label className="neg-check"><input type="checkbox" name="confirmed" required/>Entendi e confirmo o arquivamento.</label>{error&&<p className="neg-error" role="alert">{error}</p>}
    <footer><button type="button" disabled={busy} onClick={onClose}>Cancelar</button><button className="primary-button" disabled={busy}>{busy?"Arquivando…":"Confirmar arquivamento"}</button></footer>
  </form></Dialog>;
}
function HistoryDialog({deal,onClose}:{deal:Deal;onClose:()=>void}) {
  const [items,setItems]=useState<Activity[]|null>(null),[error,setError]=useState(""),[attempt,setAttempt]=useState(0);
  useEffect(()=>{const controller=new AbortController();void commercialApi<Activity[]>(`opportunities?view=timeline&id=${deal.id}`,{signal:controller.signal}).then(setItems).catch(err=>{if(!controller.signal.aborted)setError(err instanceof Error?err.message:"Falha ao carregar histórico.");});return()=>controller.abort();},[deal.id,attempt]);
  return <Dialog title="Histórico da negociação" onClose={onClose}><h3>{deal.title}</h3>{error&&<p className="neg-error" role="alert">{error}<button onClick={()=>{setError("");setAttempt(n=>n+1);}}>Tentar novamente</button></p>}{!items&&!error&&<p role="status">Carregando…</p>}<ol className="neg-timeline">{items?.map(item=><li key={item.id}><strong>{item.title}</strong><time>{new Date(item.occurredAt.endsWith("Z")?item.occurredAt:item.occurredAt.replace(" ","T")+"Z").toLocaleString("pt-BR")}</time>{item.body&&<p>{item.body}</p>}</li>)}</ol>{items?.length===0&&<p>Nenhuma atividade registrada.</p>}<p className="neg-muted">Até 100 atividades mais recentes. Ganhos não geram uma venda automática nesta etapa.</p></Dialog>;
}
