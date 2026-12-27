import {validRestTargets,validStaffRestTargets} from '../public/optimizer/rest-targets.mjs';
import {validNextDayRules} from '../public/roster-rules.mjs';

export const copy=x=>JSON.parse(JSON.stringify(x));
const validDate=n=>Number.isInteger(n)&&Math.abs(n)<=100000000;
// A saved roster belongs to the settings used when it was generated, which may
// differ from current settings after staff/period edits. Keep both without loss.
function validSavedRosters(v){
 if(!v.rosters)return true;
 if(!Array.isArray(v.rosters))return false;
 let source=v.cfg;
 if(v.snapshot){
  try{const snapshot=JSON.parse(v.snapshot);if(Array.isArray(snapshot.staff)&&Number.isInteger(snapshot.startNum)&&Number.isInteger(snapshot.endNum))source=snapshot;}catch{}
 }
 const days=source.endNum-source.startNum+1,people=source.staff.length;
 return v.rosters.every(r=>Array.isArray(r?.values)&&r.values.length===people&&r.values.every(row=>Array.isArray(row)&&row.length===days&&row.every(z=>typeof z==='string')));
}
function validLockedRestUse(use){
 return use===undefined||(use&&validDate(use.source)&&
  ((use.kind==='廃休'&&use.label==='週休')||(use.kind==='買上'&&use.label==='非番')));
}
function validRosterLocks(locks){
 if(locks===undefined)return true;
 if(!locks||typeof locks!=='object'||Array.isArray(locks))return false;
 return Object.entries(locks).every(([day,entries])=>String(Number(day))===day&&validDate(Number(day))&&
  Array.isArray(entries)&&entries.every(entry=>entry&&typeof entry.name==='string'&&typeof entry.value==='string'&&validLockedRestUse(entry.restUse)&&
   (entry.specialRestFrom===undefined||['非番','週休','その他'].includes(entry.specialRestFrom))&&
   (entry.specialTransfers===undefined||(Array.isArray(entry.specialTransfers)&&entry.specialTransfers.every(a=>a&&
    validDate(a.day)&&validDate(a.source)&&['非番','週休'].includes(a.kind)&&
    (a.sourceValue===undefined||['非番','週休'].includes(a.sourceValue))&&
    (a.kind!=='週休'||validDate(a.nonbanSource)))))));
}
function validSupportCounts(counts){
 return counts===undefined||(counts!==null&&typeof counts==='object'&&!Array.isArray(counts)&&
  Object.entries(counts).every(([day,count])=>String(Number(day))===day&&validDate(Number(day))&&Number.isInteger(count)&&count>=1&&count<=60));
}
export function validDocument(v){
 const c=v?.cfg;if(!c||!Array.isArray(c.staff)||c.staff.length<1||c.staff.length>60||!Array.isArray(c.duty)||c.duty.length<1||c.duty.length>25)return false;
 // An unfinished date edit can be saved and corrected after reopening.
 return [c.startNum,c.endNum,c.createNum].every(validDate)&&Array.isArray(c.hope)&&c.hope.length===c.staff.length&&c.hope.every(r=>Array.isArray(r)&&r.every(z=>typeof z==='string'))&&['wd','sat','sun','holDuty'].every(k=>Array.isArray(c[k])&&c[k].length===c.duty.length)&&['hol','keep'].every(k=>Array.isArray(c[k])&&c[k].every(validDate))&&['keqRaw','extraRaw'].every(k=>Array.isArray(c[k])&&c[k].every(r=>validDate(r?.num)))&&c.prioW&&['d','a','h'].every(k=>Array.isArray(c.prioW[k])&&c.prioW[k].length===3)&&c.staff.every(p=>typeof p.name==='string'&&Array.isArray(p.ok)&&p.ok.length===c.duty.length&&Array.isArray(p.pri)&&p.pri.length===c.duty.length)&&validWeekdayDuties(c)&&validNextDayRules(c.nextDayRules,c.duty.length)&&(c.restTargets===undefined||validRestTargets(c.restTargets))&&(c.restTargetsByStaffKind===undefined||validStaffRestTargets(c.restTargetsByStaffKind))&&validRosterLocks(c.rosterLocks)&&validSupportCounts(c.keepSupportCounts)&&validSavedRosters(v);
}
function validWeekdayDuties(cfg){
 const rules=cfg.weekdayDuties;
 return rules===undefined||(rules!==null&&typeof rules==='object'&&!Array.isArray(rules)&&
  Object.entries(rules).every(([day,flags])=>/^[1-5]$/.test(day)&&Array.isArray(flags)&&
   flags.length===cfg.duty.length&&flags.every(flag=>typeof flag==='boolean')));
}
export function migrateLegacy(doc){
 if(!validDocument(doc))throw Error('Invalid backup');
 const names=[...new Set(doc.cfg.staff.map(p=>p.grp?.trim()||'未設定班'))];
 const teams=names.map((name,i)=>{const cfg=copy(doc.cfg),indices=cfg.staff.flatMap((p,j)=>(p.grp?.trim()||'未設定班')===name?[j]:[]);cfg.staff=indices.map(j=>({...cfg.staff[j],grp:name}));cfg.hope=indices.map(j=>cfg.hope[j]||[]);cfg.extraRaw=cfg.extraRaw.filter(r=>!r.name||cfg.staff.some(p=>p.name===r.name));return {id:`team-${i+1}`,name,cfg,rosters:names.length===1?copy(doc.rosters||[]):[],snapshot:names.length===1?doc.snapshot||'':'',summary:names.length===1?doc.summary||'':'班ごとに分けました。設定を確認して勤務表を作成してください。'}});
 return {format:'tanmu-public-1',activeId:teams[0].id,teams};
}
export function readWorkspace(v){
 if(v?.format!=='tanmu-public-1')throw Error('対応する勤務表のバックアップではありません');
 if(!Array.isArray(v.teams)||!v.teams.length||v.teams.length>50||v.teams.some(t=>!t.id||typeof t.name!=='string'||!t.name.trim()||!validDocument(t))||new Set(v.teams.map(t=>t.id)).size!==v.teams.length||new Set(v.teams.map(t=>t.name)).size!==v.teams.length)throw Error('Invalid teams');
 const w=copy(v);
 // Unify old automatic additions while retaining explicit rest assignments and vacancies.
 for(const {cfg} of w.teams){
  for(const row of cfg.extraRaw){
   if(row.mode!=='vacancy'&&!row.fromStaffCell&&(!row.kind||row.kind==='指定なし')){
    row.kind='自動（廃休・買上あり）';
   }
  }
 }
 w.activeId=w.teams.some(t=>t.id===w.activeId)?w.activeId:w.teams[0].id;return w;
}
export function addTeam(w,name,withStaff=false){
 name=name.trim();if(!name||w.teams.some(t=>t.name===name)||w.teams.length>=50)throw Error('班名は重複しない名前で入力してください（最大50班）。');
 const active=w.teams.find(t=>t.id===w.activeId),cfg=copy(active.cfg);cfg.staff=withStaff?cfg.staff:[{...cfg.staff[0],name:'職員1',leave:-1,leaveFixed:false,pat:0}];cfg.staff.forEach(p=>{p.grp=name;delete p.annualId});cfg.hope=cfg.staff.map(()=>Array(Math.max(0,Math.min(62,cfg.endNum-cfg.startNum+1))).fill(''));cfg.extraRaw=[];cfg.keqRaw=[];cfg.specialRestOrigins=[];delete cfg.rosterLocks;
 const id=`team-${Date.now()}-${Math.random().toString(36).slice(2,8)}`;
 return {...w,activeId:id,teams:[...w.teams,{id,name,cfg,rosters:[],snapshot:'',summary:''}]};
}
export function renameTeam(w,name){
 name=name.trim();if(!name||w.teams.some(t=>t.id!==w.activeId&&t.name===name))throw Error('班名は重複しない名前で入力してください。');
 const next=copy(w),t=next.teams.find(t=>t.id===w.activeId);t.name=name;t.cfg.staff.forEach(p=>p.grp=name);if(t.snapshot){try{const c=JSON.parse(t.snapshot);c.staff.forEach(p=>p.grp=name);t.snapshot=JSON.stringify(c)}catch{t.snapshot=''}}return next;
}
