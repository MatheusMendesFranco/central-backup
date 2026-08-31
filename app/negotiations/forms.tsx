"use client";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { X } from "lucide-react";
import { PIPELINE_TEMPLATES } from "@/db/pipeline";
import { currencyExponent } from "@/db/money";
import { mutation, type Configuration, type Deal, type Pipeline, type Stage, type Outcome } from "./client";

export function Dialog({title,children,onClose,busy=false}:{title:string;children:ReactNode;onClose:()=>void;busy?:boolean}) {
  const ref=useRef<HTMLDialogElement>(null);
  const titleId=useId();
  useEffect(()=>{const dialog=ref.current;dialog?.showModal();return()=>dialog?.close();},[]);
  return <dialog className="neg-dialog" ref={ref} aria-labelledby={titleId} onCancel={e=>{e.preventDefault();if(!busy)onClose();}} onClick={e=>{if(e.target===ref.current&&!busy)onClose();}}>
    <div className="neg-dialog-content"><header><h2 id={titleId}>{title}</h2><button type="button" aria-label="Fechar" disabled={busy} onClick={onClose}><X size={20}/></button></header>{children}</div>
  </dialog>;
}
export function DealForm({pipeline,configuration,deal,onClose,onSaved}:{pipeline:Pipeline;configuration:Configuration;deal?:Deal;onClose:()=>void;onSaved:()=>void}) {
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const [key]=useState(()=>crypto.randomUUID());
  const openStages=pipeline.stages.filter(s=>s.status==="active"&&s.outcome==="open");
  const submit=async(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault();if(busy)return;setBusy(true);setError("");
    const form=new FormData(e.currentTarget);
    try {
      await mutation("opportunities",deal?"PATCH":"POST",{...Object.fromEntries(form),...(deal?{action:"update",id:deal.id,version:deal.version}:{pipelineId:pipeline.id})},deal?undefined:key);
      onSaved();
    } catch(err){setError(err instanceof Error?err.message:"Falha ao salvar.");} finally{setBusy(false);}
  };
  const amount=deal?String(deal.amountMinor/10**currencyExponent(deal.currency)):"";
  return <Dialog title={deal?"Editar negociação":"Nova negociação"} onClose={onClose} busy={busy}><form onSubmit={submit}>
    <p className="neg-muted">{pipeline.name} · os campos exigidos pela etapa são validados ao salvar.</p>
    {error&&<p role="alert" className="neg-error">{error}</p>}
    <label>Título<input name="title" required maxLength={160} defaultValue={deal?.title} placeholder="Ex.: contrato de consultoria" autoFocus/></label>
    {!deal&&<label>Etapa inicial<select name="stageId" required>{openStages.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
    <div className="neg-form-grid"><label>Valor<input name="amount" inputMode="decimal" maxLength={30} defaultValue={amount} placeholder="0,00"/></label><label>Moeda<select name="currency" defaultValue={deal?.currency||"BRL"}>{["BRL","USD","EUR","GBP","JPY","CLP","PYG"].map(c=><option key={c}>{c}</option>)}</select></label></div>
    <label>Responsável<select name="ownerId" defaultValue={deal?.ownerId??configuration.members[0]?.id??""}><option value="">Sem responsável</option>{configuration.members.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}{deal?.ownerId&&!configuration.members.some(m=>m.id===deal.ownerId)&&<option value={deal.ownerId}>{deal.ownerName||"Responsável atual"}</option>}</select></label>
    <div className="neg-form-grid"><label>Previsão de fechamento<input name="expectedCloseDate" type="date" defaultValue={deal?.expectedCloseDate}/></label><label>Origem<input name="source" maxLength={160} defaultValue={deal?.source} placeholder="Indicação, site…"/></label></div>
    <footer><button type="button" onClick={onClose} disabled={busy}>Cancelar</button><button type="submit" className="primary-button" disabled={busy||(!deal&&!openStages.length)}>{busy?"Salvando…":"Salvar negociação"}</button></footer>
  </form></Dialog>;
}
export function PipelineForm({pipeline,onClose,onSaved}:{pipeline?:Pipeline;onClose:()=>void;onSaved:(id?:string)=>void}) {
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  async function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();if(busy)return;setBusy(true);setError("");
    const form=new FormData(e.currentTarget);
    try {
      const result=await mutation<{id:string}>("pipelines",pipeline?"PATCH":"POST",{...Object.fromEntries(form),isDefault:form.get("isDefault")==="on",...(pipeline?{action:"updatePipeline",pipelineId:pipeline.id,version:pipeline.version}:{action:"createPipeline"})});
      onSaved(result.id);
    }catch(err){setError(err instanceof Error?err.message:"Falha ao salvar.");}finally{setBusy(false);}
  }
  return <Dialog title={pipeline?"Editar funil":"Criar funil"} onClose={onClose} busy={busy}><form onSubmit={submit}>
    {error&&<p role="alert" className="neg-error">{error}</p>}
    <label>Nome<input name="name" required maxLength={160} defaultValue={pipeline?.name} placeholder="Ex.: Vendas consultivas" autoFocus/></label>
    {!pipeline&&<label>Modelo inicial<select name="template" defaultValue="consultiva">{Object.entries(PIPELINE_TEMPLATES).map(([key,model])=><option key={key} value={key}>{model.name}</option>)}</select></label>}
    {pipeline&&<label className="neg-check"><input type="checkbox" name="isDefault" defaultChecked={pipeline.isDefault} disabled={pipeline.isDefault}/>{pipeline.isDefault?"Este é o funil padrão. Escolha outro para substituí-lo.":"Usar como funil padrão"}</label>}
    <p className="neg-muted">As etapas são configurações editáveis da sua empresa. O Pipeline atual e seus leads permanecem separados.</p>
    <footer><button type="button" disabled={busy} onClick={onClose}>Cancelar</button><button className="primary-button" disabled={busy}>{busy?"Salvando…":"Salvar funil"}</button></footer>
  </form></Dialog>;
}
export function StageForm({pipeline,stage,onClose,onSaved}:{pipeline:Pipeline;stage?:Stage;onClose:()=>void;onSaved:()=>void}) {
  const [busy,setBusy]=useState(false),[error,setError]=useState(""),[outcome,setOutcome]=useState<Outcome>(stage?.outcome||"open");
  async function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();if(busy)return;setBusy(true);setError("");
    const form=new FormData(e.currentTarget);
    try {
      await mutation("pipelines",stage?"PATCH":"POST",{...Object.fromEntries(form),outcome,requiredFields:form.getAll("requiredFields"),pipelineId:pipeline.id,...(stage?{action:"updateStage",stageId:stage.id,version:stage.version}:{action:"createStage"})});
      onSaved();
    }catch(err){setError(err instanceof Error?err.message:"Falha ao salvar etapa.");}finally{setBusy(false);}
  }
  return <Dialog title={stage?"Editar etapa":"Adicionar etapa"} onClose={onClose} busy={busy}><form onSubmit={submit}>
    {error&&<p role="alert" className="neg-error">{error}</p>}
    <label>Nome<input name="name" required maxLength={160} defaultValue={stage?.name} autoFocus/></label>
    <div className="neg-form-grid"><label>Resultado<select value={outcome} disabled={Boolean(stage)} onChange={e=>setOutcome(e.target.value as Outcome)}><option value="open">Aberta</option><option value="won">Ganha</option><option value="lost">Perdida</option></select></label><label>Cor<input type="color" name="color" defaultValue={stage?.color||"#3478ff"}/></label></div>
    <div className="neg-form-grid"><label>Probabilidade (%)<input type="number" name="probability" min={0} max={100} defaultValue={stage?.probability??10} disabled={outcome!=="open"}/></label><label>Prazo sugerido (dias)<input type="number" name="slaDays" min={0} max={3650} defaultValue={stage?.slaDays||0}/></label></div>
    <fieldset><legend>Campos obrigatórios para entrar</legend>{[["ownerId","Responsável"],["amountMinor","Valor maior que zero"],["expectedCloseDate","Previsão de fechamento"]].map(([key,label])=><label className="neg-check" key={key}><input type="checkbox" name="requiredFields" value={key} defaultChecked={stage?.requiredFields.includes(key)}/>{label}</label>)}</fieldset>
    <p className="neg-muted">Ganho usa 100% e perda usa 0%. Alterar a probabilidade afeta próximas entradas; negociações existentes preservam o valor registrado. Para mudar o resultado, crie outra etapa.</p>
    <footer><button type="button" disabled={busy} onClick={onClose}>Cancelar</button><button className="primary-button" disabled={busy}>{busy?"Salvando…":"Salvar etapa"}</button></footer>
  </form></Dialog>;
}
