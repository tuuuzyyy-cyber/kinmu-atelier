export const restKinds=['廃休','買上'];

export function periodRestLimits(days,holidays){
 const limits={'廃休':0,'買上':0};
 for(const day of days){
  if(holidays.includes(day))continue;
  const weekday=new Date(day*86400000).getUTCDay();
  if(weekday===0)limits.廃休++;
  if(weekday===6)limits.買上++;
 }
 return limits;
}

export function targetIssue(cfg){
 for(const kind of restKinds){
  const goal=cfg.restTargets?.[kind];
  if(goal==null)continue;
  if(!Number.isSafeInteger(goal)||goal<0)return kind+'の1人あたりの上限は0以上の整数で指定してください。';
  const datesByPerson=new Map();
  const dates=new Set([...cfg.extraRaw.map(row=>row.num),...Object.keys(cfg.rosterLocks??{}).map(Number)]);
  for(const day of [...dates].filter(d=>d>=cfg.startNum&&d<=cfg.endNum).sort((a,b)=>a-b)){
   const rows=cfg.extraRaw.filter(r=>r.num===day&&r.kind===kind);
   const locks=(cfg.rosterLocks?.[day]??[]).filter(c=>(c.restUse?.kind??({'週休':'廃休','非番':'買上'}[c.restLabel]))===kind);
   const date=new Date(day*86400000);
   const label=(date.getUTCMonth()+1)+'/'+date.getUTCDate();
   if(goal===0&&(rows.length||locks.length))return label+'の'+kind+'指定があります。1人あたりの上限は0回です。';
   for(const name of new Set([...rows,...locks].map(r=>r.name).filter(Boolean))){
    if(!datesByPerson.has(name))datesByPerson.set(name,[]);
    datesByPerson.get(name).push(label);
   }
  }
  for(const [name,dates] of datesByPerson)if(dates.length>goal)
   return name+'さんの'+kind+'は上限'+goal+'回に対し指定済みが'+dates.length+'回あります。対象日：'+dates.join('、')+'。指定または上限を変更してください。';
 }
 return '';
}

export function targetSummary(cfg,uses){
 return restKinds.map(kind=>{
  const actual=Object.values(uses).filter(use=>use.kind===kind).length;
  const goal=cfg.restTargets?.[kind];
  return kind+' 計'+actual+'回'+(goal==null?'':'（1人上限'+goal+'回）');
 }).join('　');
}
