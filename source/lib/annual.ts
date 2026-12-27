import type defaults from './defaults';
import type {Roster} from './roster-types';

import {REST,OTHER_WORK,SUPPORT} from '../public/optimizer/input.mjs';

export class AnnualDataError extends Error {}

type Config=typeof defaults;
export const categories=['年休','計年','夏休','冬休','特休'] as const;
export type Category=typeof categories[number];
export const maxima={年休:40,計年:40,夏休:10,冬休:10,特休:40};
export type Plan=Partial<Record<Category,number>>;
export type Entry={cfg:Config;roster:Roster;option:number;partial?:true};
export type Archive={records:Entry[];plans:Record<number,Record<string,Plan>>};
export const emptyArchive=():Archive=>({records:[],plans:{}});
export function fiscalYear(day:number){
 const d=new Date(day*86400000);
 return d.getUTCFullYear()-(d.getUTCMonth()<3?1:0);
}
// A future year only counts once an actual goal (including zero) is saved.
export function retention(archive:Archive,proposedYear?:number){
 let latest=proposedYear;
 for(const entry of archive.records){
  const year=fiscalYear(entry.cfg.endNum);
  if(latest===undefined||year>latest)latest=year;
 }
 for(const [key,plans] of Object.entries(archive.plans)){
  if(!Object.values(plans).some(plan=>Object.keys(plan).length))continue;
  if(latest===undefined||+key>latest)latest=+key;
 }
 if(latest===undefined)return;
 const first=latest-2;
 const start=Date.UTC(first,3,1)/86400000;
 const expired=archive.records.filter(r=>r.cfg.endNum<start).length;
 const crossing=archive.records.some(r=>r.cfg.startNum<start&&r.cfg.endNum>=start);
 let goals=0;
 for(const [key,plans] of Object.entries(archive.plans)){
  if(+key<first)for(const plan of Object.values(plans))goals+=Object.keys(plan).length;
 }
 const message=expired||goals||crossing?
  first+'〜'+latest+'年度の3年度分を保存します。'+(expired||goals?'範囲外の勤務表'+expired+'件、予定日数の設定'+goals+'件を削除します。':'')+
  (crossing?'年度をまたぐ1件は'+first+'年4月1日以降のみ閲覧用に残します。':''):'';
 return {first,latest,start,message};
}

// A cut week cannot be regenerated. Keep only the visible period and its assignments.
function trimEntry(entry:Entry,start:number):Entry{
 const {cfg,roster,option}=entry;
 const offset=start-cfg.startNum;
 const days=cfg.endNum-start+1;
 const trimmed:Config={...cfg,startNum:start,createNum:start,hol:[],keep:[],extraRaw:[],keqRaw:[],
  hope:cfg.staff.map(()=>Array(days).fill('')),specialRestOrigins:[]};
 delete trimmed.rosterLocks;
 delete trimmed.keepSupportCounts;
 return {partial:true,option,cfg:trimmed,roster:{
  values:roster.values.map(row=>row.slice(offset)),kinds:roster.kinds.map(row=>row.slice(offset)),
  verified:true,pattern:'',night:'',extra:'',seed:roster.seed??0
 }};
}

export function retainThreeYears(archive:Archive):Archive{
 const range=retention(archive);
 const plans=Object.fromEntries(Object.entries(archive.plans).filter(([year])=>
  range&&+year>=range.first&&+year<=range.latest));
 if(!range?.message&&Object.keys(plans).length===Object.keys(archive.plans).length)return archive;
 const records=range?.message?archive.records.filter(r=>r.cfg.endNum>=range.start)
  .map(r=>r.cfg.startNum<range.start?trimEntry(r,range.start):r):archive.records;
 return {records,plans};
}

export function conflict(records:Entry[],cfg:Config){
 return records.find(({cfg:c})=>c.startNum<=cfg.endNum&&c.endNum>=cfg.startNum);
}
export function samePeriod(a:Config,b:Config){
 return a.startNum===b.startNum&&a.endNum===b.endNum;
}
export function checkValues(cfg:Config,roster:Roster){
 const allowed=new Set([...cfg.duty,...REST,...OTHER_WORK,SUPPORT,'計年','特休','祝休']);
 roster.values.forEach((row,p)=>{
  // Use the generation snapshot, even after the current staff category changes.
  const index=row.findIndex((value,d)=>{
   if(value===''&&cfg.staff[p]?.kind==='応援要員'&&!cfg.hope?.[p]?.[d]&&
      !cfg.rosterLocks?.[cfg.startNum+d]?.some(cell=>cell.name===cfg.staff[p].name&&cell.value))return false;
   return !value||!allowed.has(value);
  });
  if(index<0)return;
  const date=new Date((cfg.startNum+index)*86400000).toISOString().slice(0,10);
  if(row[index]==='')throw new AnnualDataError(date+' '+cfg.staff[p].name+' の勤務が空欄です。');
  throw new AnnualDataError(date+' '+cfg.staff[p].name+' の「'+row[index].slice(0,32)+'」は登録された担務・休暇名と一致しません。');
 });
}

export function saveEntry(archive:Archive,entry:Entry){
 const {cfg,roster}=entry;
 if(roster.verified!==true)throw Error('検証済みの案を選んでください。');
 checkValues(cfg,roster);
 const range=retention(archive);
 if(range&&cfg.startNum<range.start)throw new AnnualDataError('保存できるのは'+range.first+'年度以降です。');
 const previous=conflict(archive.records,cfg);
 if(previous&&!samePeriod(previous.cfg,cfg))throw Error('記録済みの期間と重なっています。');
 const records=archive.records.filter(item=>item!==previous);
 records.push(structuredClone(entry));
 records.sort((a,b)=>a.cfg.startNum-b.cfg.startNum);
 return retainThreeYears({...archive,records});
}
export function progress(actual:number,goal?:number){
 if(!goal)return {text:'－',tone:'none'};
 const rate=actual*100/goal;
 const tone=rate>100?'over':rate===100?'done':rate>=75?'blue':rate>=50?'yellow':rate>=25?'orange':'red';
 return {text:Math.round(rate)+'%',tone};
}
export function annualRows(archive:Archive,year:number,staff:Config['staff']){
 const people=new Map<string,{name:string;removed:boolean;dates:Record<Category,number[]>}>();
 function include(person:Config['staff'][number],removed:boolean){
  const id=person.annualId!;
  if(!people.has(id))people.set(id,{name:person.name,removed,dates:{年休:[],計年:[],夏休:[],冬休:[],特休:[]}});
  return people.get(id)!;
 }
 staff.forEach(person=>include(person,false));
 for(const {cfg,roster} of archive.records){
  if(fiscalYear(cfg.startNum)>year||fiscalYear(cfg.endNum)<year)continue;
  cfg.staff.forEach((person,p)=>{
   const row=include(person,true);
   roster.values[p].forEach((value,i)=>{
    const day=cfg.startNum+i;
    if(fiscalYear(day)!==year)return;
    const label=value==='年休'&&person.kind==='本務者'?'計年':value==='特別休'?'特休':value;
    if(Object.hasOwn(row.dates,label))row.dates[label as Category].push(day);
   });
  });
 }
 return Array.from(people,([id,row])=>({id,...row}));
}

function validIds(cfg:Config){
 const ids=cfg.staff.map(p=>p.annualId);
 return ids.every(id=>id&&/^[a-z0-9-]{1,80}$/i.test(id)&&!Object.hasOwn(Object.prototype,id))&&new Set(ids).size===ids.length;
}

// Add IDs once on import. Preserve the previous stale/current state of an existing roster.
export function prepareTeam<T extends {cfg:Config;snapshot:string;annual?:Archive}>(team:T,validDocument:(v:unknown)=>boolean){
 const {cfg,annual}=team;
 if(annual===null||(annual===undefined&&cfg.staff.some(person=>person.annualId))){
  throw new AnnualDataError('年度記録が欠落しています。履歴と予定日数を保護するため、別のバックアップを選んでください。');
 }
 if(annual===undefined){
  const current=team.snapshot===JSON.stringify(cfg);
  cfg.staff.forEach(person=>person.annualId=crypto.randomUUID());
  if(current)team.snapshot=JSON.stringify(cfg);
  team.annual=emptyArchive();
 }else{
  const invalid=()=>{throw new AnnualDataError('年度記録に欠落・重複または不正な値があります。別のバックアップを選んでください。')};
  if(!validIds(cfg)||!Array.isArray(annual.records)||!annual.plans||typeof annual.plans!=='object'||Array.isArray(annual.plans))invalid();
  let end=-Infinity;
  for(const entry of annual.records){
   const {cfg:c,roster,option}=entry;
   if(!validDocument({cfg:c,rosters:[roster]})||!validIds(c)||roster.verified!==true||
    !Number.isInteger(option)||option<0||option>2||c.startNum<=end||c.endNum-c.startNum>27||
    (entry.partial===true?c.endNum<c.startNum||c.startNum!==Date.UTC(fiscalYear(c.startNum),3,1)/86400000:
      entry.partial!==undefined||c.endNum-c.startNum<13)||
    !Array.isArray(roster.kinds)||roster.kinds.length!==c.staff.length||
    !roster.kinds.every(row=>Array.isArray(row)&&row.length===c.endNum-c.startNum+1))invalid();
   checkValues(c,roster);
   end=c.endNum;
  }
  for(const [year,plans] of Object.entries(annual.plans)){
   if(!/^-?\d+$/.test(year)||!Number.isFinite(Date.UTC(+year,3,1))||!plans||typeof plans!=='object'||Array.isArray(plans))invalid();
   for(const [id,plan] of Object.entries(plans)){
    if(!id||!plan||typeof plan!=='object'||Array.isArray(plan)||Object.hasOwn(Object.prototype,id))invalid();
    for(const [key,n] of Object.entries(plan)){
     if(!Object.hasOwn(maxima,key)||!Number.isInteger(n)||n<0||n>maxima[key as Category])invalid();
    }
   }
  }
 }
 return team as T & {annual:Archive};
}
