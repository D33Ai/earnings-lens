import { MODEL_VERSION, normalizeFinancials, normalizeAssumptions, valueCompany, hashValuationInput } from './valuation.ts';
import type { Financials, ValuationAssumptions, ValuationResult } from './valuation.ts';

export interface ReplaySegment { id:string; speaker:string; text:string; role?:string; startSeconds?:number; endSeconds?:number }
export interface ReplayInsight { id:string;category:string;direction:string;title:string;interpretation:string;evidence:{segmentId:string;quote:string}[];review?:{status:string;reason:string} }
export interface ReplayAnalysis { summary:string;insights:ReplayInsight[];questions:string[] }
export interface ReplaySource { id:string;title:string;url?:string;kind:string;section:string }
export interface ReplayResult {
  financials:Financials;assumptions:ValuationAssumptions;result:ValuationResult;financialFingerprint:string;
  sources:ReplaySource[];notices:string[];transcript:{name:string;segments:ReplaySegment[]};
  qualitative:{origin:string;analysis:ReplayAnalysis|null;provenance?:Record<string,unknown>};verified:boolean;
}
function object(value:unknown):Record<string,unknown> { if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Expected a JSON object.'); return value as Record<string,unknown>; }
function string(value:unknown,max=80000):string { if(typeof value!=='string'||value.length>max)throw new Error('Invalid or oversized text in research bundle.');return value; }
function canonical(value:unknown):string { if(value===null||typeof value!=='object')return JSON.stringify(value);if(Array.isArray(value))return `[${value.map(canonical).join(',')}]`;const row=value as Record<string,unknown>;return `{${Object.keys(row).sort().map(key=>`${JSON.stringify(key)}:${canonical(row[key])}`).join(',')}}`; }
export function safeSourceUrl(value:unknown):string|undefined { if(value==null||value==='')return undefined;const url=new URL(string(value,2000));if(url.protocol!=='https:'||url.username||url.password)throw new Error('Imported source URLs must use HTTPS without embedded credentials.');return url.href; }
export async function replayResearchBundle(value:unknown,fallbackAssumptions:ValuationAssumptions):Promise<ReplayResult> {
  const parsed=object(value);
  if(parsed.schemaVersion!=null&&parsed.schemaVersion!=='1.0')throw new Error('Unsupported research bundle schema version.');
  if(parsed.modelVersion!=null&&parsed.modelVersion!==MODEL_VERSION)throw new Error(`This bundle uses a different model version. Expected ${MODEL_VERSION}.`);
  const financials=normalizeFinancials((parsed.financials||parsed) as Financials);
  const assumptions=normalizeAssumptions((parsed.assumptions||fallbackAssumptions) as ValuationAssumptions);
  const result=valueCompany(financials,assumptions);
  const financialFingerprint=await hashValuationInput(financials,assumptions);
  if(parsed.financialFingerprint!=null&&parsed.financialFingerprint!==financialFingerprint)throw new Error('Financial fingerprint mismatch. This bundle differs from its recorded inputs.');
  if(parsed.result!=null&&canonical(parsed.result)!==canonical(result))throw new Error('Calculated output mismatch. The saved output does not exactly replay under this model.');
  if(parsed.sources!=null&&!Array.isArray(parsed.sources))throw new Error('Bundle sources must be an array.');
  if(Array.isArray(parsed.sources)&&parsed.sources.length>40)throw new Error('Supply no more than 40 source references.');
  const sources=(parsed.sources as unknown[]||[]).map((source,i)=>{const row=object(source);return {id:string(row.id||`imported-${i+1}`,200),title:string(row.title||row.id||'User-supplied reference',500),url:safeSourceUrl(row.url),kind:'imported',section:`User-supplied reference; source authenticity has not been verified. ${typeof row.section==='string'?row.section.slice(0,1500):''}`};});
  const transcriptRow=parsed.transcript?object(parsed.transcript):{};
  if(transcriptRow.segments!=null&&!Array.isArray(transcriptRow.segments))throw new Error('Transcript segments must be an array.');
  const rawSegments=transcriptRow.segments as unknown[]||[];
  if(rawSegments.length>600)throw new Error('Research bundles support up to 600 transcript segments.');
  const ids=new Set<string>();let textLength=0;
  const segments=rawSegments.map(segment=>{const row=object(segment);const id=string(row.id,80);if(!/^[a-zA-Z0-9_-]+$/.test(id)||ids.has(id))throw new Error('Transcript segment IDs must be unique and non-empty.');ids.add(id);const text=string(row.text,6000);textLength+=text.length;const result:ReplaySegment={id,speaker:string(row.speaker,160),text,...(row.role!==undefined?{role:string(row.role,80)}:{})};for(const key of ['startSeconds','endSeconds'] as const){if(row[key]!=null){if(typeof row[key]!=='number'||!Number.isFinite(row[key])||row[key]<0||row[key]>86400)throw new Error('Invalid transcript timestamp.');result[key]=row[key];}}if(result.startSeconds!==undefined&&result.endSeconds!==undefined&&result.endSeconds<result.startSeconds)throw new Error('A transcript segment cannot end before it starts.');return result;});
  if(textLength>80000)throw new Error('Transcript exceeds 80,000 characters.');
  const qualitative=parsed.qualitative?object(parsed.qualitative):{};
  let analysis:ReplayAnalysis|null=null;
  if(qualitative.analysis){const data=object(qualitative.analysis);if(!Array.isArray(data.insights)||!Array.isArray(data.questions)||data.insights.length>50||data.questions.length>50)throw new Error('Invalid qualitative analysis.');analysis={summary:string(data.summary),questions:data.questions.map(q=>string(q,2000)),insights:data.insights.map(insight=>{const row=object(insight);if(!Array.isArray(row.evidence)||row.evidence.length>20)throw new Error('Invalid insight evidence.');const evidence=row.evidence.map(ref=>{const e=object(ref);const segmentId=string(e.segmentId,100),quote=string(e.quote,10000);if(!quote||!segments.find(s=>s.id===segmentId)?.text.includes(quote))throw new Error('A qualitative citation does not match its transcript segment.');return {segmentId,quote};});const reviewed=row.review?object(row.review):null;return {id:string(row.id,100),category:string(row.category,100),direction:string(row.direction,100),title:string(row.title,1000),interpretation:string(row.interpretation),evidence,...(reviewed?{review:{status:string(reviewed.status,100),reason:string(reviewed.reason,5000)}}:{})};})};}
  const notices=['Imported record: financial values, sources, transcript identity and qualitative claims require independent review.'];
  if(Array.isArray(parsed.notices))notices.push(...parsed.notices.slice(0,30).map(n=>string(n,2000)));
  return {financials,assumptions,result,financialFingerprint,sources,notices,transcript:{name:typeof transcriptRow.name==='string'?transcriptRow.name.slice(0,300):segments.length?'Imported transcript':'',segments},qualitative:{origin:analysis?`Imported analysis · ${typeof qualitative.origin==='string'?qualitative.origin.slice(0,200):'provenance unverified'}`:'No analysis attached',analysis,...(qualitative.provenance?{provenance:object(qualitative.provenance)}:{})},verified:typeof parsed.financialFingerprint==='string'&&parsed.result!=null};
}
