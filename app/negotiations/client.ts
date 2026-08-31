import { tenantFetch } from "../tenant-fetch";
export type Outcome = "open" | "won" | "lost";
export type Stage = { id:number; name:string; position:number; color:string; probability:number; outcome:Outcome; status:string; requiredFields:string[]; slaDays:number; version:number };
export type Pipeline = { id:string; name:string; description:string; version:number; status:string; isDefault:boolean; stages:Stage[] };
export type Option = { id:number; name:string };
export type Configuration = { pipelines:Pipeline[]; reasons:Option[]; members:Option[]; capabilities:string[] };
export type Deal = { id:number; title:string; pipelineId:string; stageId:number; version:number; ownerId:number|null; ownerName:string; amountMinor:number; currency:string; probability:number; expectedCloseDate:string; outcome:Outcome; stageEnteredAt:string; source:string };
export type Page = { items:Deal[]; nextCursor:number|null };
export type Summary = { metrics:{stageId:number;currency:string;count:number;amountMinor:number;weightedMinor:number}[]; stalled:{id:number;title:string;days:number;slaDays:number}[] };
export type Activity = { id:number;title:string;body:string;occurredAt:string };
export class ApiError extends Error { status:number; constructor(message:string,status:number) {super(message);this.status=status;} }
export async function commercialApi<T>(path:string,init:RequestInit={}):Promise<T> {
  const timeout=AbortSignal.timeout(25000);
  const response=await tenantFetch(`/api/v1/${path}`,{...init,cache:"no-store",signal:init.signal?AbortSignal.any([init.signal,timeout]):timeout});
  const result=await response.json();
  if(!response.ok) throw new ApiError(result.error||"Não foi possível concluir a operação.",response.status);
  return result.data as T;
}
export const mutation = <T>(path:string,method:"POST"|"PATCH",body:Record<string,unknown>,key?:string) => commercialApi<T>(path,{method,headers:{"Content-Type":"application/json",...(key?{"Idempotency-Key":key}:{})},body:JSON.stringify(body)});
export const outcomeLabel = (outcome:Outcome) => ({open:"Em aberto",won:"Ganha",lost:"Perdida"})[outcome];
