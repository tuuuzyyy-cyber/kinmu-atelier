// Preserve the value used in saved requests and backups.
export const FLEX_REST = '休み希望（種類おまかせ）';
export const FLEX_REST_LABEL = 'おまかせ休暇';

export const SEASONAL_LEAVE = ['冬休','夏休'];

export function canRequestSeasonalLeave(weekday) {
 return weekday >= 1 && weekday <= 5;
}

// Keep saved requests and solver values independent of the labels shown in tables.
export function restLabelForDisplay(value) {
 if (value === '特別休') return '特休';
 if (value === '祝日休') return '祝休';
 return value === FLEX_REST ? FLEX_REST_LABEL : value;
}

export function flexibleRestDisplay(text) {
 return text.replaceAll('特別休','特休').replaceAll('祝日休','祝休')
  .replaceAll(FLEX_REST, FLEX_REST_LABEL).replaceAll('おまかせ希望休', FLEX_REST_LABEL);
}

export function specialRestOrigin(request, generated, usualRest, previous) {
 if (request === '特別休' && previous) return previous;
 const before = request === FLEX_REST ? (generated || usualRest) : (request || generated || usualRest);
 return before === '非番' || before === '週休' ? before : 'その他';
}

/**
 * Missing rules in an existing backup preserve the original night-duty preference.
 * @param {string[]} duties
 * @param {{after:number,next:number[]}[] | undefined} savedRules
 * @returns {{after:number,next:number[]}[]}
 */
export function nextDayRulesFor(duties, savedRules) {
 if (savedRules !== undefined) return savedRules;
 const night = duties.indexOf('夜');
 return night < 0 ? [] : [{after:night,next:duties.flatMap((name,index)=>['中A','中B','夜'].includes(name)?[index]:[])}];
}

export function validNextDayRules(rules, dutyCount) {
 if (rules === undefined) return true;
 const validDuty = value => Number.isInteger(value) && value >= 0 && value < dutyCount;
 return Array.isArray(rules) && rules.every(rule=>rule && validDuty(rule.after) &&
  Array.isArray(rule.next) && rule.next.every(validDuty) && new Set(rule.next).size === rule.next.length) &&
  new Set(rules.map(rule=>rule.after)).size === rules.length;
}

export function dutyFlagsForDay(cfg, weekday, holiday) {
 if (holiday) return cfg.holDuty;
 if (weekday === 6) return cfg.sat;
 if (weekday === 0) return cfg.sun;
 return cfg.weekdayDuties?.[weekday] ?? cfg.wd;
}

export function splitDutyAreas(areas) {
 return String(areas ?? '').split(/[、,，\/／\s\u3000]+/).filter(Boolean);
}

export function dutiesForDay(cfg, day) {
 const weekday = new Date(day * 86400000).getUTCDay();
 const flags = dutyFlagsForDay(cfg, weekday, cfg.hol.includes(day));
 const excluded = new Set((cfg.keqRaw ?? []).filter(row => row.num === day).flatMap(row => splitDutyAreas(row.areas)));
 const vacancies = new Set((cfg.extraRaw ?? []).filter(row => row.mode === 'vacancy' && row.num === day).map(row => row.dutyIndex));
 const base = [], required = [], cancelled = [];
 cfg.duty.forEach((name, index) => {
  if (!flags[index] && !vacancies.has(index)) return;
  base.push(index);
  (excluded.has(name) ? cancelled : required).push(index);
 });
 return {base, required, cancelled};
}

// Older backups contain only the selected dates. Each of those dates means one person.
export function supportTargetFor(cfg, day) {
 if (!cfg.keep.includes(day)) return 0;
 return cfg.keepSupportCounts?.[day] ?? 1;
}

// Reserve existing required districts on the generation copy, preserving the saved automatic choice.
export function resolveAutoDutyRows(cfg, pass = 0) {
 const groups = new Map();
 for (const row of cfg.extraRaw ?? []) {
  if (!row.autoDuty || row.num < cfg.startNum || row.num > cfg.endNum) continue;
  if (row.kind !== '自動（廃休・買上あり）') {
   const date = new Date(row.num*86400000).toISOString().slice(0,10);
   return {error:date+'：自動（担当区のみ）の方法を「自動（廃休・買上あり）」に変更するか、担当区を選び直してください。'};
  }
  if (!groups.has(row.num)) groups.set(row.num, []);
  groups.get(row.num).push(row);
 }
 if (!groups.size) return {cfg};
 const resolved = new Map();
 for (const [day, rows] of groups) {
  // A locked day must reuse its saved allocation. Other days can try
  // ordinary coverage first, then different districts and eligible people.
  const locked = !!cfg.rosterLocks?.[day]?.length;
  const optional = !locked && rows.every(row => !row.name);
  if (pass === 0 && optional) {
   rows.forEach(row => resolved.set(row,[]));
   continue;
  }
  const variant = locked ? 0 : Math.max(0,pass-1);
  const regularWeek = Math.floor((day-cfg.startNum)/7);
  if (optional && pass >= 3 && (variant+day+regularWeek)%4===0) {
   rows.forEach(row => resolved.set(row,[]));
   continue;
  }
  const required = new Set(dutiesForDay(cfg, day).required);
  const reserved = new Set();
  const excluded = new Set(cfg.keqRaw.filter(r => r.num === day).flatMap(r => splitDutyAreas(r.areas)));
  const fixed = cfg.staff.map((p,i) => cfg.rosterLocks?.[day]?.find(c => c.name === p.name)?.value || cfg.hope[i]?.[day-cfg.startNum]);
  const locks = cfg.rosterLocks?.[day] ?? [];
  fixed.forEach((value,i) => {
   if (!locks.some(lock => lock.name === cfg.staff[i].name && lock.extraDuty)) reserved.add(cfg.duty.indexOf(value));
  });
  const named = new Set();
  for (const r of cfg.extraRaw.filter(r => r.num === day)) {
   if (r.dutyIndex != null) reserved.add(r.dutyIndex);
   if (r.name) named.add(r.name);
  }
  const areaOptions = cfg.staff.map((p,i) => cfg.duty.flatMap((duty,index) =>
   duty && required.has(index) && !reserved.has(index) && !excluded.has(duty) && p.ok[index] && (!fixed[i] ||
    (fixed[i] === duty && locks.some(lock => lock.name === p.name && lock.extraDuty))) ? [index] : []));
  const people = cfg.staff.map((_,i)=>i);
  if (variant) {
   const offset = (variant*7+day)%people.length;
   people.push(...people.splice(0,offset));
   for (const options of areaOptions) if (options.length) {
    options.push(...options.splice(0,(variant+day)%options.length));
   }
  }
  const owners = new Map(), chosen = new Map();
  function place(person, seen) {
   for (const duty of areaOptions[person]) {
    if (seen.has(duty)) continue;
    seen.add(duty);
    if (!owners.has(duty) || place(owners.get(duty),seen)) {
     owners.set(duty,person);
     return true;
    }
   }
   return false;
  }
  for (const row of [...rows].sort((a,b) => Number(!!b.name)-Number(!!a.name))) {
   for (let n=0;n<row.count;n++) {
    const person = people.find(i => !chosen.has(i) &&
     (row.name ? cfg.staff[i].name === row.name : !named.has(cfg.staff[i].name)) && place(i,new Set()));
    if (person === undefined) {
     const date = new Date(day*86400000).toISOString().slice(0,10);
     return {error:date+'：増員を配置できません。当日の必要担務に割り当てられる区が不足しています（自動・担当区のみ）。'};
    }
    chosen.set(person,row);
   }
  }
  for (const [duty,person] of owners) {
   const row = chosen.get(person);
   if (!resolved.has(row)) resolved.set(row,[]);
   resolved.get(row).push({...row,mode:'vacancy',count:1,dutyIndex:duty});
  }
 }
 return {cfg:{...cfg,extraRaw:cfg.extraRaw.flatMap(row => resolved.get(row) ?? [row])}};
}


export function scheduleCellTone(value, staffingRest=false, assigned=false) {
 if(staffingRest)return 'hope-staffing-rest';
 if(!value&&!assigned)return 'hope-auto';
 if([FLEX_REST,...SEASONAL_LEAVE,'特別休','年休','計年','週休','非番','祝日休'].includes(value))return 'hope-rest';
 return ['出張','研修'].includes(value)?'hope-other':'hope-duty';
}
