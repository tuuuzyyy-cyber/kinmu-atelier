// Model the original rest first. The selected transfers change only rest labels.
export function specialPlan(cfg,days){
 const base=structuredClone(cfg), requests=[];
 for(const [p,person] of cfg.staff.entries())for(const day of days){
  const lock=cfg.rosterLocks?.[day.date]?.find(c=>c.name===person.name);
  if((cfg.hope[p]?.[day.index]||lock?.value)!=='特別休')continue;
  const kind=cfg.specialRestOrigins?.find(r=>r.name===person.name&&r.num===day.date)?.from ??
   lock?.specialRestFrom ?? (!day.holiday?(day.weekday===0?'週休':day.weekday===6?'非番':''):'');
  if(!['非番','週休'].includes(kind))continue;
  const held=Object.values(cfg.rosterLocks??{}).flat().filter(c=>c.name===person.name)
   .flatMap(c=>c.specialTransfers??[]).find(r=>r.day===day.date&&r.kind===kind);
  requests.push({p,day:day.date,kind,held});
  base.hope[p][day.index]=kind;
 }
 function baselineLock(p,date,value){
  const lock=base.rosterLocks?.[date]?.find(c=>c.name===cfg.staff[p].name);
  if(lock)lock.value=value;
 }
 for(const r of requests){
  baselineLock(r.p,r.day,r.kind);
  if(r.held){baselineLock(r.p,r.held.source,'年休');if(r.held.nonbanOriginal)baselineLock(r.p,r.held.nonbanSource,'非番');}
 }
 return {base,requests};
}

export function applyTransfers(values,records,start){
 for(const r of records){
  values[r.p][r.day-start]='特別休';
  values[r.p][r.source-start]='非番';
 }
 for(const r of records)if(r.kind==='週休')values[r.p][r.nonbanSource-start]='週休';
}

export function checkTransfers(cfg,days,values,records){
 const {base,requests}=specialPlan(cfg,days);
 if(records.length!==requests.length)return {error:'特別休の振替記録が不足'};
 const original=values.map(row=>row.slice()),used=new Set(),intermediates=new Set();
 for(const req of requests){
  const r=records.find(r=>r.day===req.day&&r.kind===req.kind&&r.p===req.p);
  if(!r)return {error:'特別休の指定日と記録が不一致'};
  const d=r.day-cfg.startNum,s=r.source-cfg.startNum,key=r.p+':'+s;
  if(!days[s]||days[s].off||used.has(key)||values[r.p][d]!=='特別休'||
   (req.held&&req.held.source!==r.source))return {error:'特別休の年休振替先が不正'};
  used.add(key);
  if(r.kind==='週休'){
   const n=r.nonbanSource-cfg.startNum,k=r.p+':'+n;
   if(!days[n]||days[n].holiday||Math.floor(n/7)!==Math.floor(d/7)||n===s||intermediates.has(k)||
    (req.held&&req.held.nonbanSource!==r.nonbanSource)||values[r.p][n]!=='週休')return {error:'特別休の同週の非番振替が不正'};
   const borrowed=records.some(other=>other.p===r.p&&other.kind==='非番'&&other.source===r.nonbanSource);
   if(r.nonbanOriginal===borrowed)return {error:'特別休の非番振替記録が不一致'};
   intermediates.add(k);
   original[r.p][n]='非番';
  }
 }
 for(const r of records){
  const s=r.source-cfg.startNum;
  if(original[r.p][s]!=='非番')return {error:'消費した年休の振替先が不一致'};
  original[r.p][s]='年休';original[r.p][r.day-cfg.startNum]=r.kind;
 }
 for(const day of days)for(const lock of cfg.rosterLocks?.[day.date]??[]){
  const p=cfg.staff.findIndex(person=>person.name===lock.name);
  if(values[p]?.[day.index]!== (lock.value==='計年'?'年休':lock.value))return {error:'固定した勤務表と不一致'};
 }
 return {base,original};
}
