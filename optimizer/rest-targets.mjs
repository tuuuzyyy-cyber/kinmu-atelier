export const restKinds=['廃休','買上'];
export const restStaffKinds=['本務者','非常勤','応援要員'];

export function restTargetsFor(cfg,staffKind){
 const group=restStaffKinds.includes(staffKind)?cfg.restTargetsByStaffKind?.[staffKind]:undefined;
 return group??cfg.restTargets??{};
}

export function allowsPeriodRest(targets,kind){
 return targets[kind]==null||targets[kind]>0;
}

export function validRestTargets(targets){
 return targets!==null&&typeof targets==='object'&&!Array.isArray(targets)&&
  Object.entries(targets).every(([kind,value])=>restKinds.includes(kind)&&Number.isSafeInteger(value)&&value>=0);
}

export function validStaffRestTargets(groups){
 return groups!==null&&typeof groups==='object'&&!Array.isArray(groups)&&
  Object.entries(groups).every(([kind,targets])=>restStaffKinds.includes(kind)&&validRestTargets(targets));
}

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
 if((cfg.restTargets!==undefined&&!validRestTargets(cfg.restTargets))||
    (cfg.restTargetsByStaffKind!==undefined&&!validStaffRestTargets(cfg.restTargetsByStaffKind))){
  return '廃休・買上の1人あたりの上限は0以上の整数で指定してください。';
 }
 const staffByName=new Map(cfg.staff.map(person=>[person.name.trim(),person]));
 const dates=[...new Set([...cfg.extraRaw.map(row=>row.num),...Object.keys(cfg.rosterLocks??{}).map(Number)])]
  .filter(day=>day>=cfg.startNum&&day<=cfg.endNum).sort((a,b)=>a-b);
 for(const kind of restKinds){
  const datesByPerson=new Map();
  const noneAllowed=cfg.staff.every(person=>person.kind==='応援要員'||restTargetsFor(cfg,person.kind)[kind]===0);
  for(const day of dates){
   const rows=cfg.extraRaw.filter(row=>row.num===day&&row.kind===kind);
   const locks=(cfg.rosterLocks?.[day]??[]).filter(c=>(c.restUse?.kind??({'週休':'廃休','非番':'買上'}[c.restLabel]))===kind);
   const date=new Date(day*86400000);
   const label=(date.getUTCMonth()+1)+'/'+date.getUTCDate();
   if(noneAllowed&&(rows.length||locks.length))return label+'の'+kind+'指定があります。対象職員の1人あたりの上限は0回です。';
   for(const name of new Set([...rows,...locks].map(r=>r.name?.trim()).filter(Boolean))){
    if(!datesByPerson.has(name))datesByPerson.set(name,[]);
    datesByPerson.get(name).push(label);
   }
  }
  for(const [name,days] of datesByPerson){
   const goal=restTargetsFor(cfg,staffByName.get(name)?.kind)[kind];
   if(goal!=null&&days.length>goal){
    return name+'さんの'+kind+'は上限'+goal+'回に対し指定済みが'+days.length+'回あります。対象日：'+days.join('、')+'。指定または上限を変更してください。';
   }
  }
 }
 return '';
}

export function targetSummary(cfg,uses){
 const entries=Object.entries(uses);
 function format(staffKind,assignments){
  const targets=restTargetsFor(cfg,staffKind);
  return restKinds.map(kind=>{
   const actual=assignments.filter(([,use])=>use.kind===kind).length;
   const goal=targets[kind];
   return kind+' 計'+actual+'回'+(goal==null?'':'（1人上限'+goal+'回）');
  }).join('　');
 }
 if(!Object.keys(cfg.restTargetsByStaffKind??{}).length)return format(undefined,entries);
 const groupOf=person=>restStaffKinds.includes(person?.kind)?person.kind:'';
 return [...restStaffKinds,''].filter(kind=>kind!=='応援要員'&&cfg.staff.some(person=>groupOf(person)===kind)).map(kind=>{
  const matching=entries.filter(([key])=>groupOf(cfg.staff[Number(key.split(':')[0])])===kind);
  return (kind||'区分未指定')+'：'+format(kind,matching);
 }).join(' ／ ');
}
