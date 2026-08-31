import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

registerHooks({
  resolve(specifier, context, next) {
    if(specifier.startsWith("@/")) specifier=new URL(`../${specifier.slice(2)}`,import.meta.url).href;
    if(specifier.startsWith(".")||specifier.startsWith("file:")) {
      const url=new URL(specifier,context.parentURL);
      for(const suffix of [".ts",".tsx","/index.tsx"]) if(existsSync(fileURLToPath(url)+suffix)) return {url:url.href+suffix,shortCircuit:true};
    }
    return next(specifier,context);
  },
  load(url,context,next) {
    if(url.endsWith(".tsx")) return {format:"module",shortCircuit:true,source:ts.transpileModule(readFileSync(fileURLToPath(url),"utf8"),{compilerOptions:{module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText};
    return next(url,context);
  },
});
const {DealForm,PipelineForm,StageForm}=await import("../app/negotiations/forms.tsx");
const {default:Negotiations}=await import("../app/negotiations/index.tsx");
const stage={id:1,name:"Proposta",status:"active",outcome:"open",probability:40,position:0,color:"#3478ff",requiredFields:["ownerId"],slaDays:3,version:1};
const pipeline={id:"pipeline-a",name:"Serviços",description:"",status:"active",isDefault:true,version:1,stages:[stage]};
const configuration={pipelines:[pipeline],members:[{id:1,name:"Responsável A"}],reasons:[],capabilities:[]};
const noop=()=>{};
test("new deal form exposes owner, money, stage and expected date with labels",()=>{
  const html=renderToStaticMarkup(createElement(DealForm,{pipeline,configuration,onClose:noop,onSaved:noop}));
  for(const field of ["title","stageId","amount","currency","ownerId","expectedCloseDate","source"]) assert.match(html,new RegExp(`name="${field}"`));
  assert.match(html,/Responsável A/);assert.match(html,/<dialog[^>]*aria-labelledby=/);assert.match(html,/aria-label="Fechar"/);
});
test("stage and pipeline configuration render bounded controls without replacing login",()=>{
  const stageHtml=renderToStaticMarkup(createElement(StageForm,{pipeline,stage,onClose:noop,onSaved:noop}));
  assert.match(stageHtml,/min="0" max="100"/);assert.match(stageHtml,/name="requiredFields"/);assert.match(stageHtml,/name="slaDays"/);
  assert.match(stageHtml,/próximas entradas/);
  const pipelineHtml=renderToStaticMarkup(createElement(PipelineForm,{onClose:noop,onSaved:noop}));
  assert.match(pipelineHtml,/Vendas consultivas/);assert.match(pipelineHtml,/Imobiliário/);assert.match(pipelineHtml,/Pipeline atual/);
});
test("negotiations shell renders accessible loading and explains legacy coexistence",()=>{
  const html=renderToStaticMarkup(createElement(Negotiations));
  assert.match(html,/role="status"/);assert.match(html,/sem copiar ou alterar/);
  assert.doesNotMatch(html,/Novo funil|Nova negociação/); // no capabilities loaded: deny by default
});
