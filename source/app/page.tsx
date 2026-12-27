'use client';
import SetupPath,{fresh,guideKey,readGuide} from '../components/setup-path';
import {dateFromDay,isoDay as iso} from '../lib/roster-dates';
import {scheduleCellTone,dutiesForDay,splitDutyAreas,SEASONAL_LEAVE,FLEX_REST,FLEX_REST_LABEL,restLabelForDisplay,flexibleRestDisplay,nextDayRulesFor,specialRestOrigin} from '../public/roster-rules.mjs';
import type {FailureKind,Roster,StaffingEntry} from '../lib/roster-types';
import {useState,useEffect,useRef} from 'react';
import {BookOpen,CalendarDays,Users,SlidersHorizontal,ChevronLeft,ChevronRight,ChevronDown,Plus,ArrowUpRight,Download,Check,CheckCheck,ShieldCheck,Sparkles,Clock3,Leaf,HelpCircle,X,FileUp,Printer,LoaderCircle,AlertCircle,PanelLeftClose,RotateCcw} from 'lucide-react';
import RosterPrint from '../components/roster-print';
import FailureTable, {type FailureDiagnostic} from '../components/failure-table';
import SettingsFieldGuide from '../components/settings-field-guide';
import FailureSummary from '../components/failure-summary';
import DatePicker from '../components/date-picker';
import DateListCalendar from '../components/date-list-calendar';
import TableViewport from '../components/table-viewport';
import RosterButtonGuide from '../components/roster-button-guide';
import InputDialogGuide from '../components/input-dialog-guide';
import {releasableRest} from '../lib/full-rest.mjs';
import UnifiedInputTable,{hopeSteps} from '../components/unified-input-table';
import StaffInputDialog from '../components/staff-input-dialog';
import DayStaffingDialog from '../components/day-staffing-dialog';
import {canRequestAnnualLeave,isStaffRest,nextStaffingRow,nextSupportSlot} from '../components/staffing-input-rules';
import {Dialog,DialogContent,DialogTitle,DialogDescription} from '../components/ui/dialog';
import ReductionCalendar from '../components/reduction-calendar';
import SupportCalendar from '../components/support-calendar';
import ReviewDesk from '../components/review-desk';
import {addAudit} from '../lib/audit';
import {createRosterWorker} from '../lib/roster-worker';
import {periodRestLimits,restTargetsFor,targetIssue} from '../public/optimizer/rest-targets.mjs';
import {searchLimitSeconds} from '../public/optimizer/solve.mjs';
import defaults from '../lib/defaults';
import {nameWarning,nextStaffName,renameStaff} from '../lib/staff-names';
import {annualPlan,isAnnualLeave} from '../public/optimizer/input.mjs';
import {dutyLockDates,dutyReferences,removeDuty} from '../lib/duties.mjs';
import useTeamWorkspace from '../lib/use-team-workspace';
import {inspectBackup} from '../lib/use-team-workspace';
import {readLocal} from '../lib/local-db';
import RestoreComparison from '../components/restore-comparison';
import {annualSteps} from '../components/annual-guide';
import {AnnualRecords,RecordButton,sections} from '../components/annual-records';
import {AnnualDataError,fiscalYear,type Entry} from '../lib/annual';
import {AlertDialog,AlertDialogAction,AlertDialogCancel,AlertDialogContent,AlertDialogDescription,AlertDialogFooter,AlertDialogTitle,AlertDialogTrigger} from '../components/ui/alert-dialog';
type Cfg=typeof defaults;
type DeletionKind='staff'|'duty'|'extraRaw'|'nextDayRules';

const dayLabel=(n:number)=>{let d=dateFromDay(n);return `${d.getUTCMonth()+1}/${d.getUTCDate()}`};
const MAX_STAFF = 30;
const MAX_DUTIES = 25;
const rest=(s:string)=>[FLEX_REST,...SEASONAL_LEAVE,'特別休','年休','計年','週休','非番','祝日休'].includes(s);
const redDateColumn=(n:number,holidays:number[])=>holidays.includes(n)||dateFromDay(n).getUTCDay()===0?'date-red-col':'';
const weekdayOptions=[1,2,3,4,5];
const weekdayLabel=(day:number)=>'日月火水木金土'[day]+'曜日';
const dutyLabel=(name:string,index:number)=>name||`担務${index+1}`;
const clone=<T,>(x:T):T=>JSON.parse(JSON.stringify(x));

function download(name:string,text:string,type:string){let a=document.createElement('a');let u=URL.createObjectURL(new Blob([text],{type}));a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000)}
const csvCell=(x:unknown)=>'"'+String(x??'').replaceAll('"','""')+'"';
function ClearInputsControl({count,team,from,to,detail,reason,onClear}:{count:number;team:string;from:string;to:string;detail:string;reason:string;onClear:()=>void}){
 const [confirming,setConfirming]=useState(false);
 return <div className="hope-clear-control">
  <div className="hope-actions"><span className="status-badge">{count}件入力済み</span>
   <button type="button" className="button secondary" disabled={!!reason} aria-expanded={confirming&&!reason} onClick={()=>setConfirming(v=>!v)}><RotateCcw size={16}/>入力をクリア</button>
  </div>
  {reason&&<small>{reason}</small>}
  {confirming&&!reason&&<div role="group" aria-label="入力のクリア確認" className="hope-clear-confirm">
   <p><strong>{team}の{count}件をクリアしますか？</strong><br/>{from} ～ {to} の{detail}</p>
   <div><button type="button" className="button secondary" onClick={()=>setConfirming(false)}>キャンセル</button>
   <button type="button" className="button primary" onClick={()=>{setConfirming(false);onClear()}}>{count}件をクリアする</button></div>
  </div>}
 </div>
}
const guideSteps=[
 {title:'班・基本設定',tab:'settings',setting:'basic',hint:'班を選び、開始日と祝日を確認しましょう。'},
 {title:'職員別設定',tab:'settings',setting:'staff',hint:'氏名から右へ順に入力します。最後の担務の次は、次の職員の氏名です。'},
 {title:'曜日別の配置',tab:'settings',setting:'duty',hint:'平日・土曜・日曜・祝日に必要な担務を選びましょう。'},
 {title:'翌日の配慮',tab:'settings',setting:'next-day',hint:'「職員別設定」で「適用」にした職員について、元の担務の翌日に優先する担務や休みを設定します。配置条件によっては希望どおりにならない場合があります。'},
 {title:'希望休・指定勤',tab:'hope',hint:'日付ボタン、職員のマス、行の右端の「全休」の順に使い方を確認します。'},
 {title:'勤務表の作成',tab:'roster',hint:'「3案を自動作成」を押し、できた案を選んで確認しましょう。'},
 {title:'休暇集計',tab:'annual',hint:'「年度設定」で各休暇の予定日数を選びます。勤務表で「記録する」を押すと、4月から翌年3月までの「年間集計」に反映されます。数字を押すと取得日、「勤務表履歴」からは印刷や修正ができます。'},
];

const navLabels:Record<string,[string,string]>={
 '使い方ナビ':['使い方','ナビ'],'勤務表':['勤務表',''],'希望休・指定勤':['希望休','指定勤'],
 '配置設定':['配置','設定'],'休暇集計':['休暇','集計'],'自動生成':['自動','生成']
};
function NavText({label}:{label:string}){
 const [first,last]=navLabels[label];
 return <span className="bottom-menu-text"><span>{first}</span>{label==='希望休・指定勤'&&<i>・</i>}<span>{last}</span></span>;
}
const hopeGuideIndex=guideSteps.findIndex(step=>step.tab==='hope');

function StaffNameInput({staff,index,onSave}:{staff:Cfg['staff'];index:number;onSave:(name:string)=>void}){
 const [draft,setDraft]=useState<string|null>(null);
 const value=draft??staff[index].name;
 const warning=nameWarning(staff,index,value);
 const warningId='staff-name-warning-'+index;
 return <>
  <input aria-label={`職員${index+1}氏名`} value={value}
   aria-invalid={!!warning} aria-describedby={warning?warningId:undefined}
   onChange={e=>setDraft(e.target.value)}
   onKeyDown={e=>{
    if(e.key==='Enter'&&!e.nativeEvent.isComposing)e.currentTarget.blur();
    if(e.key==='Escape'&&!e.nativeEvent.isComposing)setDraft(null);
   }}
   onBlur={()=>{
    if(draft!==null&&!warning&&value.trim()!==staff[index].name)onSave(value.trim());
    setDraft(null);
   }}/>
  {warning&&<span role="alert" id={warningId} className="staff-name-warning">{warning}</span>}
 </>;
}

export default function Home(){
 const [guideIndex,setGuideIndex]=useState<number|null>(null);
 const [fieldIndex,setFieldIndex]=useState(0);
 const [journey,updateJourney]=useState(fresh);
 const [guideTeam,setGuideTeam]=useState('');
 const [backupGuide,setBackupGuide]=useState(false);
 const [welcome,setWelcome]=useState(false);
 const [storageIssue,setStorageIssue]=useState(false);
 function openGuideStep(index:number,field=0,only=false){
  setBackupGuide(false);setWelcome(false);setHelp(false);
  const step=guideSteps[index];
  if(!step){setGuideIndex(null);return}
  if(index===6){field=Math.min(field,annualSteps.length-1);setAnnualSection(annualSteps[field].section)}
  if(index===4)field=Math.min(field,cfg.staff.some(s=>s.kind!=='応援要員')?2:1);
  if(index===5)field=Math.min(field,9);
  updateJourney(j=>({...j,step:index,field,only}));
  setFieldIndex(field);setGuideIndex(index);setTab(step.tab);if(step.setting)setSetting(step.setting);
  document.querySelector('main')?.scrollTo(0,0);
 }
 function endGuide(){setBackupGuide(false);setGuideIndex(null);setHelp(false);setWelcome(false)}
 function goAnnualStep(index:number){
  if(index<0){openGuideStep(guideSteps.findIndex(step=>step.tab==='roster'),0,journey.only);return}
  setAnnualSection(annualSteps[index].section);
  setFieldIndex(index);
 }
 function nextHopeStep(){
  if(cfg.staff.length&&fieldIndex<hopeSteps.length-1&&(fieldIndex!==1||cfg.staff.some(s=>s.kind!=='応援要員')))setFieldIndex(fieldIndex+1);
  else advanceGuide(hopeGuideIndex,false);
 }
 function advanceGuide(index:number,pass:boolean){
  if(!pass&&index===0&&(!validStart||!validDays||targetIssue(cfg))){
   setError(targetIssue(cfg)||'開始日は日曜日、期間は14〜28日間にしてください。');return;
  }
  if(!pass&&index===1&&annualWarnings.length){setError(annualWarnings.join('\n'));return}
  if(index===5&&(!roster?.verified||stale))pass=true;
  const done=journey.done.filter(i=>i!==index),passed=journey.passed.filter(i=>i!==index);
  if(pass)passed.push(index);else done.push(index);
  let next=index+1;
  while(next<7&&((next===3&&skipNext)||(journey.only&&done.includes(next))))next++;
  updateJourney(j=>({...j,done,passed}));
  if(next>=7){endGuide();setNotice('案内を終了しました。確認済み '+done.length+'／7');return}
  openGuideStep(next,0,journey.only);
 }
 const {initialCleanup,finishCleanup,workspace,active,editing,openHistory,closeHistory,setAnnual,hydrated,saved,loadError,saveError,retrySave,recoveryData,setCfg,setRosters,setSnapshot,setSummary,switchTeam,createTeam,rename,restoreWorkspace,restoreTime}=useTeamWorkspace();const {cfg,rosters,snapshot,summary}=active;
 const [annualSection,setAnnualSection]=useState('年間集計');
 const [selectedYear,setYear]=useState<number>();
 const year=selectedYear??fiscalYear(cfg.startNum);
 const [opened,setOpened]=useState<Entry>();
 const beforeHistory=useRef(0);
 const [cancelHistory,setCancelHistory]=useState(false);
 const pendingSeconds=useRef<number|undefined>(undefined);
 const [annualExtras,setAnnualExtras]=useState<number[]|null>(null);
 const [pendingBackup,setPendingBackup]=useState<({name:string}&ReturnType<typeof inspectBackup>)|null>(null);
 const [restoring,setRestoring]=useState(false);
 const [restoreError,setRestoreError]=useState('');
 const [readingBackup,setReadingBackup]=useState(false);
 const [backupError,setBackupError]=useState(''),[showBackup,setShowBackup]=useState(false);
 const backupText=showBackup?JSON.stringify(workspace):'';
 const recoveryFile=useRef<HTMLInputElement>(null);
 const pastedBackup=useRef<HTMLTextAreaElement>(null),shownBackup=useRef<HTMLTextAreaElement>(null);
 const [generationError,setGenerationError]=useState<{message:string;seconds?:number;diagnostic?:FailureDiagnostic;failureKind?:FailureKind}|null>(null);
 const [outputPreview,setOutputPreview]=useState(false);
 const [deletedDuty,setDeletedDuty]=useState<{teamId:string;name:string;before:Cfg;after:string}|null>(null);
 const [pendingDeletion,setPendingDeletion]=useState<{kind:DeletionKind;index:number;teamId:string;name:string;rowVersion?:string}|null>(null);
 const deleteTrigger=useRef<HTMLButtonElement|null>(null);
 const [inputTarget,setInputTarget]=useState<{day:number;person?:number}|null>(null);
 const [addingTeam,setAddingTeam]=useState(false),[newTeamName,setNewTeamName]=useState(''),[copyStaff,setCopyStaff]=useState(false),[renameValue,setRenameValue]=useState('');
 const [tab,setTab]=useState('roster'),[setting,setSetting]=useState('basic'),[option,setOption]=useState(0),[busy,setBusy]=useState(false),[progress,setProgress]=useState(''),[notice,setNotice]=useState(''),[error,setError]=useState(''),[team,setTeam]=useState('すべての班'),[help,setHelp]=useState(false);
 const worker=useRef<Worker|null>(null);
 const workerDeadline=useRef<ReturnType<typeof setTimeout>|null>(null);
 useEffect(()=>()=>{worker.current?.terminate();if(workerDeadline.current!==null)clearTimeout(workerDeadline.current);},[]);
 useEffect(()=>{if(!notice)return;let t=setTimeout(()=>setNotice(''),5500);return()=>clearTimeout(t)},[notice]);
 const previousCfg=(()=>{try{return JSON.parse(snapshot)}catch{return null}})();const structureMatches=previousCfg?.startNum===cfg.startNum&&previousCfg?.endNum===cfg.endNum&&JSON.stringify(previousCfg?.staff?.map((p:any)=>p.name))===JSON.stringify(cfg.staff.map(p=>p.name));const roster=structureMatches?rosters[Math.min(option,rosters.length-1)]:undefined;const validStart=Number.isInteger(cfg.startNum)&&dateFromDay(cfg.startNum).getUTCDay()===0;const nd=cfg.endNum-cfg.startNum+1;const validDays=Number.isInteger(nd)&&nd>=14&&nd<=28;const days=validDays?Array.from({length:nd},(_,i)=>cfg.startNum+i):[];
 const annualOverrides=validDays?cfg.staff.flatMap((person,p)=>{
  const {manual,target}=annualPlan(cfg,p);
  const required=Math.max(target,manual)+(annualExtras?.[p]??0);
  return required>target?[{name:person.name,required,target}]:[];
 }):[];
 const annualWeekdays=days.filter(day=>canRequestAnnualLeave(day,cfg.hol)).length;
 const annualWarnings=validDays?cfg.staff.filter(person=>person.kind!=='応援要員'&&person.leaveFixed&&person.leave>annualWeekdays).map(person=>
  person.name+'さんは年休を'+person.leave+'回に固定しています。この期間で年休を置ける平日は'+annualWeekdays+'日です。回数固定を外すか、固定回数を減らしてください。'
 ):[];

 const hasHolidayCancellation=days.some((day,j)=>cfg.hol.includes(day)&&cfg.staff.some((_,p)=>
  roster?.extraRestUses?.[p+':'+j]?.kind==='廃休'||roster?.extraRestLabels?.[p+':'+j]==='週休'));
 const stale=hasHolidayCancellation||snapshot!==JSON.stringify(cfg);
 const restLimits=periodRestLimits(days,cfg.hol);
 const weeks=Math.ceil(days.length/7);const visible=days.map((n,j)=>({n,j}));const groups=Array.from(new Set(cfg.staff.map(p=>p.grp)));
 function pendingCellLabel(person:number,j:number){
  if(!roster||!stale)return '';
  const current=cfg.hope[person]?.[j]||'';
  const before=previousCfg.hope?.[person]?.[j]||'';
  const sameCell=(row:StaffingEntry)=>row.name===cfg.staff[person].name&&row.num===cfg.startNum+j&&
   (row.kind==='買上'||row.kind==='廃休');
  const extra=cfg.extraRaw.find(sameCell);
  const oldExtra:StaffingEntry|undefined=previousCfg.extraRaw?.find(sameCell);
  if(extra&&(extra.kind!==oldExtra?.kind||extra.dutyIndex!==oldExtra?.dutyIndex||extra.supportSlot!==oldExtra?.supportSlot||extra.restSourceNum!==oldExtra?.restSourceNum)){
   return [extra.kind,extra.supportSlot!=null?'補助':extra.dutyIndex!=null?cfg.duty[extra.dutyIndex]:''].filter(Boolean).join('・');
  }
  if(current===before&&!(oldExtra&&!extra))return '';
  return current==='年休'&&cfg.staff[person].kind==='本務者'?'計年':restLabelForDisplay(current||(cfg.staff[person].kind==='応援要員'?'解除':'自動'));
 }
 const locked=(n:number)=>!!cfg.rosterLocks?.[n];
 const withoutLocks=(c:Cfg)=>JSON.stringify({...c,rosterLocks:undefined});
 const canCapture=!hasHolidayCancellation&&roster&&roster.verified!==false&&previousCfg&&withoutLocks(previousCfg)===withoutLocks(cfg);
 const lockUnavailable=loadError?'端末のデータを読み込めません。保存状態を確認してください。':!hydrated?'データを読み込み中です。':busy?'勤務表の作成が終わるまでお待ちください。':'';
 const captureUnavailable=!rosters.length?'先に勤務表を作成してください。':
  hasHolidayCancellation?'祝日に廃休があるため、再作成してください。':
  !roster||!previousCfg||withoutLocks(previousCfg)!==withoutLocks(cfg)?'設定が変わったため、再作成してください。':
  roster.verified===false?'未成立の確認用勤務表です。成立した案を作成してください。':'';
 function toggleDates(target:number[]){
  if(!target.length||busy||!hydrated||loadError)return;
  const release=target.every(locked);
  if(!release&&(!canCapture||!roster))return;
  edit(c=>{
   const locks={...c.rosterLocks};
   for(const n of target){
    if(release)delete locks[n];
    else if(!locks[n]&&roster){
     const day=n-c.startNum;
     locks[n]=c.staff.map((person,i)=>{
      const specialTransfers=roster.specialTransfers?.filter(r=>r.p===i&&(r.day===n||r.source===n||r.nonbanSource===n))
       .map(({day,source,sourceValue,kind,nonbanSource,nonbanOriginal})=>({day,source,sourceValue,kind,nonbanSource,nonbanOriginal}));
      const value=roster.values[i][day];
      const flexSubstitute=c.hope[i]?.[day]===FLEX_REST&&(value==='非番'||value==='週休');
      const specialRestFrom=value==='特別休'?c.specialRestOrigins?.find(r=>r.name===person.name&&r.num===n)?.from:undefined;
      const extraDuty=roster.extraDutyCells?.[i+':'+day];
      const restUse=roster.extraRestUses?.[i+':'+day];
      return {name:person.name,value,...(extraDuty?{extraDuty:true}:{}),...(restUse?{restUse}:{}),kind:roster.kinds?.[i]?.[day],restLabel:roster.extraRestLabels?.[i+':'+day],
       ...(flexSubstitute?{flexSubstitute:true as const}:{}),...(specialRestFrom?{specialRestFrom}:{}),...(specialTransfers?.length?{specialTransfers}:{})};
     });
    }
   }
   c.rosterLocks=Object.keys(locks).length?locks:undefined;
  });
  setNotice(release?'対象日の固定を解除しました。':'表示中の案から対象日の配置を固定しました。');
 }
 const isReview=roster?.verified===false;
 const reviewReason=isReview?roster.stopReason||roster.issues?.find(s=>/^\[(停止原因|入力・探索)\]/.test(s))||'保存された確認事項を確認してください。':'';
 const failureDiagnostic=generationError?generationError.diagnostic:roster?.diagnostics;
 const verifiedRoster=canCapture?roster:undefined;
 const people=cfg.staff.map((p,i)=>({...p,i}));const hopeCount=cfg.hope.reduce((a,r)=>a+r.slice(0,days.length).filter(Boolean).length,0);
 function clearHopeInputs(){
  if(!hopeCount || busy || !hydrated || loadError) return;
  edit(c=>{
   for(const row of c.hope)row.fill('',0,days.length);
   c.specialRestOrigins=(c.specialRestOrigins||[]).filter(r=>c.rosterLocks?.[r.num]?.some(entry=>entry.name===r.name&&entry.value==='特別休'));
  });
  setNotice('希望休・指定勤をクリアしました。');
 }
 const adjustmentPeriod=new Set(days);
 const clearableAdjustment=(c:Cfg,row:{num:number})=>adjustmentPeriod.has(row.num)&&!c.rosterLocks?.[row.num]?.length;
 const adjustmentCounts=(rows:{num:number}[])=>({
  clearable:rows.filter(row=>clearableAdjustment(cfg,row)).length,
  protected:rows.filter(row=>adjustmentPeriod.has(row.num)&&!clearableAdjustment(cfg,row)).length,
 });
 const extraCounts=adjustmentCounts(cfg.extraRaw),reductionCounts=adjustmentCounts(cfg.keqRaw);
 const inputsDisabled=busy||!hydrated||!!loadError;
 const canAddStaff=!inputsDisabled&&cfg.staff.length<MAX_STAFF;
 const canAddDuty=!inputsDisabled&&cfg.duty.length<MAX_DUTIES;
 function clearAdjustmentInputs(kind:'keqRaw'|'extraRaw'){
  if(inputsDisabled)return;
  const label=kind==='keqRaw'?'欠区':'増員（欠員を含む）';
  edit(c=>{
   if(kind==='keqRaw')c.keqRaw=c.keqRaw.filter(row=>!clearableAdjustment(c,row));
   else c.extraRaw=c.extraRaw.filter(row=>!clearableAdjustment(c,row));
  });
  setNotice('表示期間の'+label+'の入力をクリアしました。');
 }
 function adjustmentClearControl(kind:'keqRaw'|'extraRaw',label:string,count:number){
  return <ClearInputsControl key={active.id+'-'+cfg.startNum+'-'+cfg.endNum+'-'+count}
   count={count} team={active.name} from={iso(cfg.startNum)} to={iso(cfg.endNum)}
   detail={label+'の入力を消去します。勤務表を固定した日の設定は保持します。'}
   reason={!hydrated?'データを読み込み中です。':loadError?'端末の保存状態を確認してください。':busy?'勤務表を作成中です。':!count?'クリアできる入力はありません。':''}
   onClear={()=>clearAdjustmentInputs(kind)}/>;
 }
 function edit(fn:(v:Cfg)=>void){setCfg(old=>{let n=clone(old);fn(n);return n});setError('');setGenerationError(null)}
 function addStaff(){
  if(!canAddStaff)return;
  edit(n=>{
   if(n.staff.length>=MAX_STAFF)return;
   const dutyCount=n.duty.length;
   n.staff.push({annualId:crypto.randomUUID(),name:nextStaffName(n.staff),grp:active.name,leave:-1,kind:'本務者',
    ok:Array(dutyCount).fill(false),pri:Array(dutyCount).fill(0),hojo:0,nightAfter:false,pat:0});
   n.hope.push(Array(days.length).fill(''));
  });
 }
 function addDuty(){
  if(!canAddDuty)return;
  edit(n=>{
   if(n.duty.length>=MAX_DUTIES)return;
   let num=n.duty.length+1;
   while(n.duty.includes(`担務${num}`))num++;
   n.duty.push(`担務${num}`);
   for(const flags of [n.wd,n.sat,n.sun,n.holDuty,...Object.values(n.weekdayDuties??{})])flags?.push(false);
   for(const person of n.staff){
    person.ok.push(false);
    person.pri.push(0);
   }
  });
 }
 const nextDayRules=nextDayRulesFor(cfg.duty,cfg.nextDayRules);
 const nextRuleDuty=cfg.duty.findIndex((_,index)=>nextDayRules.every(rule=>rule.after!==index));
 const pendingDuty=pendingDeletion?.kind==='duty'?dutyReferences(cfg,pendingDeletion.index):null;
 const pendingDutyLocks=pendingDuty&&pendingDeletion?dutyLockDates(cfg,pendingDeletion.index):[];
 const pendingStaffExtras=pendingDeletion?.kind==='staff'
  ?(cfg.extraRaw as {name?:string}[]).filter(row=>row.name?.trim()===pendingDeletion.name.trim()).length:0;
 function requestDeletion(kind:DeletionKind,index:number,trigger:HTMLButtonElement){
  if(busy||!hydrated||loadError)return;
  const row=(kind==='extraRaw'?cfg[kind][index]:undefined) as {num:number;mode?:string;kind?:string;name?:string;restSourceNum?:number}|undefined;
  if(row&&cfg.rosterLocks?.[row.num]?.length)return;
  const rule=kind==='nextDayRules'?nextDayRules[index]:undefined;
  const name=kind==='staff'?cfg.staff[index]?.name:kind==='duty'?cfg.duty[index]:
   rule?dutyLabel(cfg.duty[rule.after],rule.after)+'の翌日の配慮':
   row?iso(row.num)+'の'+(row.name&&(row.kind==='廃休'||row.kind==='買上')?row.name+'さんの'+row.kind:row.mode==='vacancy'?'欠員':'増員'):undefined;
  if(name===undefined)return;
  deleteTrigger.current=trigger;
  setPendingDeletion({kind,index,name,teamId:active.id,rowVersion:JSON.stringify(row??rule)});
 }
 function confirmDeletion(){
  if(!pendingDeletion||busy||!hydrated||loadError||pendingDeletion.teamId!==active.id)return;
  const {kind,index,name}=pendingDeletion;
  if(kind==='staff'){
   if(cfg.staff.length<=1||cfg.staff[index]?.name!==name)return;
   edit(n=>{
    n.staff.splice(index,1);
    n.hope.splice(index,1);
    n.extraRaw=n.extraRaw.filter((row:{name?:string})=>row.name?.trim()!==name.trim());
    n.specialRestOrigins=(n.specialRestOrigins||[]).filter(row=>row.name!==name);
    if(n.rosterLocks)for(const [day,entries] of Object.entries(n.rosterLocks))n.rosterLocks[day]=entries.filter(entry=>entry.name!==name);
   });
   setNotice(`${name}さんを削除しました。勤務表を再作成してください。`);
   return;
  }
  if(kind==='nextDayRules'){
   if(JSON.stringify(nextDayRules[index])!==pendingDeletion.rowVersion)return;
   edit(n=>{n.nextDayRules=nextDayRulesFor(n.duty,n.nextDayRules).filter((_,i)=>i!==index)});
   setNotice(`${name}を削除しました。勤務表を再作成してください。`);
   return;
  }
  if(kind==='extraRaw'){
   const rowVersion=pendingDeletion.rowVersion;
   if(JSON.stringify(cfg[kind][index])!==rowVersion||cfg.rosterLocks?.[cfg.extraRaw[index]?.num]?.length)return;
   edit(n=>{if(JSON.stringify(n[kind][index])===rowVersion&&!n.rosterLocks?.[n.extraRaw[index]?.num]?.length)n[kind].splice(index,1)});
   setNotice(`${name}を削除しました。勤務表を再作成してください。`);
   return;
  }
  if(cfg.duty.length<=1||cfg.duty[index]!==name||pendingDutyLocks.length)return;
  const refs=dutyReferences(cfg,index);
  const next=removeDuty(cfg,index);
  setDeletedDuty({teamId:active.id,name:refs.name,before:clone(cfg),after:JSON.stringify(next)});
  setCfg(next);setError('');setGenerationError(null);setOutputPreview(false);
  setNotice(`担務「${refs.name}」を削除しました。勤務表を再作成してください。`);
 }
 function undoDuty(){
  if(!deletedDuty||busy||!hydrated||loadError||deletedDuty.teamId!==active.id||deletedDuty.after!==JSON.stringify(cfg))return;
  setCfg(clone(deletedDuty.before));setDeletedDuty(null);setError('');setGenerationError(null);setOutputPreview(false);setNotice('担務の削除を元に戻しました。');
 }
 function field(k:keyof Cfg,v:any){edit(n=>{(n as any)[k]=v})}
 function setStaff(p:number,k:string,v:any){
  if(k==='kind'&&(v==='応援要員'||cfg.staff[p].kind==='応援要員')){
   if(Object.values(cfg.rosterLocks??{}).some(rows=>rows.some(c=>c.name===cfg.staff[p].name))){
    window.alert('区分を変更する前に、勤務表の日・週の固定を解除してください。');return;
   }
   if(v==='応援要員'&&(cfg.hope[p].some(x=>x&&!cfg.duty.includes(x))||cfg.extraRaw.some(e=>e.name===cfg.staff[p].name))){
    window.alert('希望休・指定勤で、この職員の休暇・補助・研修・出張や増員指定を解除してください。指定済みの担務は残せます。');return;
   }
  }
  edit(n=>{
   if(k==='name')renameStaff(n,p,v);
   else (n.staff[p] as any)[k]=v;
  });
 }
 function setHopeValue(n:Cfg,p:number,j:number,value:string){
  const name=n.staff[p].name,num=n.startNum+j,records=n.specialRestOrigins||[];
  const previous=records.find(r=>r.name===name&&r.num===num);
  if(value==='特別休'){
   const weekday=dateFromDay(num).getUTCDay(),baseRest=!n.hol.includes(num)?weekday===6?'非番':weekday===0?'週休':'':'';
   const matchedResult=n.hope[p]?.[j]===FLEX_REST?canCapture:roster?.verified!==false;
   const generated=matchedResult?roster?.values[p]?.[j]:undefined;
   const from=specialRestOrigin(n.hope[p]?.[j],generated,baseRest,previous?.from);
   n.specialRestOrigins=[...records.filter(r=>r.name!==name||r.num!==num),{name,num,from}];
  }else if(!n.rosterLocks?.[num]?.some(entry=>entry.name===name&&entry.value==='特別休')){
   n.specialRestOrigins=records.filter(r=>r.name!==name||r.num!==num);
  }
  while(n.hope.length<n.staff.length)n.hope.push([]);
  while(n.hope[p].length<j)n.hope[p].push('');
  n.hope[p][j]=value;
 }
 function releaseFullRest(p:number){
  if(inputsDisabled||!days.length)return;
  const count=releasableRest(cfg,p).length;
  if(!count)return;
  edit(n=>{
   for(const j of releasableRest(n,p))setHopeValue(n,p,j,'');
  });
  setNotice(cfg.staff[p].name+'さんの「おまかせ」'+count+'日分を「自動」に戻しました。');
 }
 function setFullRest(p:number){
  if(inputsDisabled||!days.length||!cfg.staff[p]||days.some(day=>cfg.rosterLocks?.[day]?.length))return;
  const name=cfg.staff[p].name;
  const assigned=cfg.extraRaw.filter(row=>days.includes(row.num)&&row.name?.trim()===name.trim());
  if(assigned.some(row=>!isStaffRest(row)))return;
  edit(n=>{
   n.extraRaw=n.extraRaw.filter(row=>!days.includes(row.num)||row.name?.trim()!==name.trim()||!isStaffRest(row));
   for(let j=0;j<days.length;j++)setHopeValue(n,p,j,FLEX_REST);
  });
  setNotice(name+'さんの全'+days.length+'日を「おまかせ」にしました。');
 }
 function openRepairTarget(target:{day:number;person:number}){
  if(inputsDisabled||target.day<cfg.startNum||target.day>cfg.endNum||
   cfg.rosterLocks?.[target.day]?.length||!cfg.staff[target.person]||
   !cfg.hope[target.person]?.[target.day-cfg.startNum])return;
  setTab('hope');setInputTarget(target);
 }
 function releaseWorker(){
  worker.current?.terminate();worker.current=null;
  if(workerDeadline.current!==null)clearTimeout(workerDeadline.current);
  workerDeadline.current=null;setBusy(false);
 }
 const [trial,setTrial]=useState<{base:string;team:string;cfg:Cfg;options:Roster[];label:string}|null>(null);
 const lastLimit=generationError?.seconds??searchLimitSeconds(cfg);
 const retrySeconds=Math.min(300,Math.max(30,lastLimit*2));
 function run(){setWelcome(false);setBackupGuide(false);generate()}
 function generate(target?:{day:number;person:number},approved?:number[],secondsOverride?:number){
  const original=active.cfg;
  const cfg=clone(original);
  const label=target?dayLabel(target.day)+' '+cfg.staff[target.person].name+'さんを自動配置':'';
  if(target)cfg.hope[target.person][target.day-cfg.startNum]='';
  setTrial(null);
  if(worker.current)return;
  if(!target)setGenerationError(null);
  if(!validStart){setError('勤務開始日は日曜日を選択してください。');return}
  if(![cfg.nLeave,cfg.patMin,cfg.patMax].every(Number.isInteger)||
    cfg.nLeave<0||cfg.nLeave>4||
    cfg.patMin<1||cfg.patMin>5||cfg.patMax<1||cfg.patMax>5||
    cfg.staff.some(p=>!Number.isInteger(p.leave)||p.leave< -1||p.leave>20)||
    Object.entries(cfg.prioW).some(([k,a])=>a.some(v=>{
     const strength=k==='h'?v/50:v;return !Number.isInteger(strength)||strength<1||strength>100;
    }))){setError('回数・日数・優先度は入力欄の範囲内の整数で指定してください。');return}
  if(!validDays){setError('作成期間は14～28日にしてください。');return}
  if(annualWarnings.length){setGenerationError({failureKind:'inputError',message:annualWarnings.join('\n')});setTab('roster');return}
  if(cfg.staff.some((person,i)=>nameWarning(cfg.staff,i,person.name))){
   setError('職員名の空欄・重複を修正してください。');return;
  }
  for(let p=0;p<cfg.staff.length;p++)for(let j=0;j<nd;j++)if(isAnnualLeave(cfg.hope[p]?.[j])&&!canRequestAnnualLeave(cfg.startNum+j,cfg.hol)){
   setGenerationError({failureKind:'inputError',message:`${cfg.staff[p].name}さんの${dayLabel(cfg.startNum+j)}：年休・計年は土日祝に指定できません。`});setTab('roster');return;
  }
  if(!hydrated||loadError){setError('端末内データの読み込み・保存状態を確認してください。');return}
  const targetError=targetIssue(cfg);
  if(targetError){setGenerationError({failureKind:'inputError',message:targetError});setTab('roster');return}
  const input=clone(cfg);
  if(secondsOverride)input.searchLimitSeconds=secondsOverride;
  input.priority=input.staff.map(p=>p.pri);input.hojo=input.staff.map(p=>p.hojo);
  function preview(options:Roster[]){
   const differences=(r:Roster)=>r.values.reduce((n,row,p)=>n+row.filter((v,d)=>roster&&v!==roster.values[p]?.[d]).length,0);
   setTrial({base:JSON.stringify(original),team:active.id,cfg,options:[...options].sort((a,b)=>differences(a)-differences(b)),label});
  }
  const seconds=searchLimitSeconds(input);
  const began=performance.now();
  const w=createRosterWorker('optimizer');worker.current=w;
  setBusy(true);setError('');setProgress('全体最適化を開始しています…');
  let verifiedOptions:Roster[]=[];
  const timeout=()=>{
   if(worker.current!==w)return;
   releaseWorker();
   if(verifiedOptions.length){
    if(target){preview(verifiedOptions);return}
    const summary='全体最適化（新方式）：時間内に独立検証を通過した'+verifiedOptions.length+'案を採用しました。';
    if(guideRunning)openGuideStep(5,1,journey.only);
    setRosters(verifiedOptions);setSnapshot(JSON.stringify(cfg));setSummary(summary);setOption(0);setTab('roster');setNotice(summary);
    void addAudit('runs',{id:crypto.randomUUID(),team:active.id,time:Date.now(),ms:performance.now()-began,engine:'HiGHS',cfg:input,data:{type:'done',rosters:verifiedOptions,summary}}).catch(()=>setError('検証履歴を保存できませんでした。'));
    return;
   }
   setGenerationError({failureKind:'searchLimit',seconds,message:seconds+'秒の探索時間内に成立案の確認を完了できませんでした。'});
   setTab('roster');
  };
  workerDeadline.current=setTimeout(timeout,seconds*1000);
  w.onmessage=({data})=>{
   if(worker.current!==w)return;
   if(performance.now()-began>=seconds*1000){timeout();return;}
   if(data.type==='confirmAnnual'){
    releaseWorker();
    pendingSeconds.current=secondsOverride;
    setAnnualExtras(data.approved);
    return;
   }
   if(data.type==='verified'){verifiedOptions=data.rosters;return;}
   if(data.type==='progress'){
    setProgress(data.phase==='annual'?'おまかせに必要な年休回数を確認中…':data.phase==='search'?`配置候補を探索中 ${data.a} / ${data.b}`:`候補を割り当て・最終検証中 ${data.a} / ${data.b}`);
    return;
   }
   void addAudit('runs',{id:crypto.randomUUID(),team:active.id,time:Date.now(),ms:performance.now()-began,engine:'HiGHS',cfg:input,data})
    .catch(()=>setError('検証履歴を保存できませんでした。'));
   releaseWorker();setTab('roster');
   if(target){if(data.type==='done')preview(data.rosters);else setError(label+'での試算：'+(data.message??'成立案なし'));return}
   if(data.type==='error'||(data.type==='review'&&rosters.length>0)){
    setGenerationError({message:data.message??data.rosters?.[0]?.stopReason??'勤務表が未成立です。',
     seconds,diagnostic:data.diagnostics,failureKind:data.failureKind??data.rosters?.[0]?.failureKind});
    return;
   }
   if(data.type!=='done'&&data.type!=='review'){
    setGenerationError({message:'勤務表を受け取れませんでした。',failureKind:'runtimeError'});return;
   }
   if(guideRunning&&data.type==='done')openGuideStep(5,1,journey.only);
   setRosters(data.rosters);setSnapshot(JSON.stringify(cfg));setSummary(data.summary);setOption(0);
   setNotice(data.type==='review'?'未成立の確認用勤務表を作成しました。':`検証済みの勤務表を${data.rosters.length}案作成しました。`);
  };
  w.onerror=()=>{
   if(worker.current!==w)return;
   releaseWorker();setGenerationError({message:'計算を開始できませんでした。再度お試しください。',failureKind:'runtimeError'});setTab('roster');
  };
  const previousRosters=cfg.rosterLocks&&structureMatches?rosters.filter(r=>r.verified!==false&&r.extraRestUses)
   .map(({values,extraRestUses})=>({values,extraRestUses})):undefined;
  w.postMessage({cfg:input,confirmAnnual:!target&&!approved,approved,previousRosters,reference:!target&&roster&&roster.verified!==false?roster.values:undefined});
 }
 function stop(){releaseWorker();setNotice('計算を中止しました。前回の勤務表を保持しています。')}
 function csv(){if(!validStart||!validDays||!roster||stale){setNotice('最新の設定で勤務表を作成してから出力してください。');return}let lines=[...(isReview?[['未成立・確認用勤務表（条件違反・不足あり）'],['確認事項',...(roster.issues||[]).map(flexibleRestDisplay)]]:[]),['班','氏名',...days.map(n=>iso(n))],...cfg.staff.map((p,i)=>[p.grp,p.name,...roster.values[i].map(v=>v==='年休'&&p.kind==='本務者'?'計年':restLabelForDisplay(v))])];download(`${isReview?'未成立_確認用_':''}担務指定表_${active.name}_${iso(cfg.startNum)}_案${recordOption+1}.csv`,'\uFEFF'+lines.map(r=>r.map(csvCell).join(',')).join('\r\n'),'text/csv;charset=utf-8')}
 function printRoster(){if(!validStart||!validDays||!roster||stale){setNotice('最新の設定で勤務表を作成してから出力してください。');return}setOutputPreview(true)}
 function resetView(){setGuideIndex(null);setHelp(false);setYear(undefined);setOption(0);setTeam('すべての班');setInputTarget(null);setError('');setGenerationError(null);setRenameValue('')}
 function showHistory(entry:Entry){
  beforeHistory.current=option;
  setOpened(entry);openHistory(entry);resetView();setYear(year);setTrial(null);setGuideIndex(null);
  setTab('roster');window.scrollTo(0,0);
 }
 function leaveHistory(){
  closeHistory();setOpened(undefined);resetView();setYear(year);setTrial(null);
  setOption(beforeHistory.current);setTab('annual');setAnnualSection('勤務表履歴');
  window.scrollTo(0,0);
 }
 const recordOption=opened&&opened.roster===roster?opened.option:option;
 function prepareBackup(text:string,name:string){
  setBackupError('');
  try{
   const parsed=JSON.parse(text.replace(/^\uFEFF/,''));
   setRestoreError('');
   setPendingBackup({name,...inspectBackup(parsed)});
  }catch(error){
   if(error instanceof AnnualDataError){setBackupError(error.message);return}
   setBackupError('このJSONは読み込めません。勤務のアトリエで保存した全班のバックアップを選ぶか、JSON全文を貼り付けてください。');
  }
 }
 async function restore(f:File){
  setReadingBackup(true);setBackupError('');
  try{prepareBackup(await f.text(),f.name)}
  catch{setBackupError('ファイルを開けませんでした。端末に保存したJSONを選ぶか、中身を貼り付けてください。')}
  finally{setReadingBackup(false)}
 }
 async function reviewPrevious(){
  setReadingBackup(true);setBackupError('');setRestoreError('');
  try{
   const previous=await readLocal('beforeRestore');
   setPendingBackup({name:'復元直前の自動バックアップ',...inspectBackup(previous)});
  }catch{setBackupError('自動バックアップを読み込めません。保存済みのJSONを確認してください。')}
  finally{setReadingBackup(false)}
 }
 async function confirmRestore(){
  if(!pendingBackup||busy||restoring)return;
  setRestoring(true);setRestoreError('');
  try{
   await restoreWorkspace(pendingBackup.workspace);
   setPendingBackup(null);setShowBackup(false);setTrial(null);setOpened(undefined);
   if(pastedBackup.current)pastedBackup.current.value='';
   resetView();setNotice('全班のバックアップを復元しました。');
  }catch(error){
   setRestoreError(error instanceof Error&&error.message.includes('別のタブ')?error.message:
    '保存できなかったため復元を中止しました。端末の空き容量を確認してください。');
  }finally{setRestoring(false)}
 }
 async function exportBackup(){
  const name=`勤務表バックアップ_全班_${iso(cfg.startNum)}.json`;
  const json=JSON.stringify(workspace);
  const file=new File([json],name,{type:'application/json'});
  const shareData={files:[file]};
  try{
   if(navigator.share&&navigator.canShare?.(shareData)){
    await navigator.share(shareData);
    return;
   }
  }catch(error){
   if(error instanceof DOMException&&error.name==='AbortError')return;
  }
  download(name,json,'application/json');
 }
 async function copyBackup(){
  try{await navigator.clipboard.writeText(backupText);setNotice('JSONをコピーしました。')}
  catch{shownBackup.current?.focus();shownBackup.current?.select();setNotice('表示されたJSONを手動でコピーできます。')}
 }
 function addTeamNow(){try{createTeam(newTeamName,copyStaff);resetView();setAddingTeam(false);setNewTeamName('');setCopyStaff(false);setTab('settings');setSetting('staff');setNotice('班を追加しました。職員と配置条件を確認してください。')}catch(e){setError((e as Error).message)}}
 function changePeriod(k:'startNum'|'endNum',v:number){if(!Number.isFinite(v))return;if(k==='startNum'&&dateFromDay(v).getUTCDay()!==0){setError('勤務開始日は日曜日を選択してください。');return}setError('');edit(n=>{const old=n.startNum;const rows=n.hope;n[k]=v;const len=n.endNum-n.startNum+1;n.hope=n.staff.map((_,i)=>Array.from({length:Math.max(0,Math.min(28,len))},(_,j)=>rows[i]?.[j+n.startNum-old]||''))})}
 const weekLockReason=lockUnavailable||(!canCapture&&visible.some(({n})=>!locked(n))?captureUnavailable:'');
 const startDate=dateFromDay(cfg.startNum);const headline=tab==='roster'?'勤務表':tab==='hope'?'希望休・指定勤':tab==='annual'?'休暇集計':'配置設定';
 const skipNext=!cfg.staff.some(p=>p.kind!=='応援要員'&&p.nightAfter);
 const firstPending=guideSteps.findIndex((_,i)=>!journey.done.includes(i)&&!(i===3&&skipNext));
 const currentStep=guideSteps.findIndex(step=>step.tab===tab&&(!step.setting||step.setting===setting));
 const guideRunning=guideIndex!==null&&guideTeam===active.id&&currentStep===guideIndex;
 useEffect(()=>{
  if(!hydrated||editing||loadError)return;
  const {data,seen}=readGuide(active.id);
  setBackupGuide(false);setGuideIndex(null);setHelp(false);setGuideTeam(active.id);updateJourney(data);
  setWelcome(!seen&&!rosters.length&&tab==='roster');setStorageIssue(false);
 },[active.id,hydrated,editing,loadError]);
 useEffect(()=>{
  if(!hydrated||editing||guideTeam!==active.id||loadError)return;
  const data=guideRunning?{...journey,field:fieldIndex}:journey;
  if(guideRunning&&journey.field!==fieldIndex)updateJourney(data);
  try{localStorage.setItem(guideKey(active.id),JSON.stringify(data))}catch{setStorageIssue(true)}
 },[journey,guideTeam,active.id,fieldIndex,guideRunning,hydrated,editing,loadError]);
 function startHere(){
  if(currentStep<0){setGuideIndex(null);setHelp(false);setBackupGuide(true);return}
  if(tab==='annual')openGuideStep(6,Math.max(0,annualSteps.findIndex(item=>item.section===annualSection&&item.title===annualSection)));
  else if(currentStep>=0)openGuideStep(currentStep);
 }
 function resetGuide(){
  if(!window.confirm('この班の案内の進捗だけをリセットしますか？ 勤務表や入力内容は残ります。'))return;
  updateJourney(fresh());setGuideIndex(null);setBackupGuide(false);setNotice('ナビの進捗をリセットしました。');
 }
 if(tab==='audit')return <ReviewDesk key={active.id} team={active.id} name={active.name} cfg={cfg} onBack={()=>setTab('roster')} />;
 const guideActive=help||guideRunning||backupGuide;
 const teamSelector=<section className="team-workspace" aria-label="班ごとの設定"><div className="team-switch-row"><label htmlFor="workspace-team"><Users size={18}/>設定・勤務表の班</label><select id="workspace-team" aria-label="設定する班" disabled={busy||!hydrated} value={active.id} onChange={e=>{switchTeam(e.target.value);resetView()}}>{workspace.teams.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select><button className="button secondary" disabled={busy||!hydrated} aria-expanded={addingTeam} onClick={()=>setAddingTeam(!addingTeam)}><Plus size={16}/>班を追加</button></div>{addingTeam&&<div className="team-add-form"><h3>班を追加</h3><p>{active.name}の基本設定・曜日別配置をコピーします。希望休・欠区・増員・勤務表は空欄から始まります。</p><label>新しい班名<input aria-label="新しい班名" value={newTeamName} onChange={e=>setNewTeamName(e.target.value)}/></label><label className="team-copy-choice"><input type="checkbox" checked={copyStaff} onChange={e=>setCopyStaff(e.target.checked)}/>現在の班の職員別設定もコピーする</label><button className="button primary" disabled={busy||!newTeamName.trim()} onClick={addTeamNow}>追加して設定する</button><div className="team-rename"><span>選択中：<b>{active.name}</b></span><input aria-label="変更後の班名" placeholder="変更後の班名" disabled={busy||!hydrated||!!loadError} value={renameValue} onChange={e=>setRenameValue(e.target.value)}/><button className="text-link" disabled={busy||!renameValue.trim()} onClick={()=>{try{rename(renameValue);setRenameValue('');setNotice('班名を変更しました。')}catch(e){setError((e as Error).message)}}}>班名を変更</button></div></div>}</section>;
 return <><div className={tab==='settings'||tab==='annual'?'app-shell has-settings-menu':'app-shell'}>
 {tab==='settings'&&<nav className="settings-menu" aria-label="配置設定メニュー">
  {[
   ['basic','基本設定'],
   ['staff','職員別設定'],
   ['duty','曜日別の配置'],
   ['next-day','翌日の配慮'],
   ['backup','保存・バックアップ'],
  ].map(([key,label])=>(
   <button type="button" key={key} aria-current={setting===key?'page':undefined} onClick={()=>{endGuide();setSetting(key)}}>
    {label}
   </button>
  ))}
 </nav>}
 {tab==='annual'&&<nav className="settings-menu annual-menu" aria-label="休暇集計メニュー">
  {sections.map(section=><button key={section} aria-current={annualSection===section?'page':undefined} onClick={()=>{
   if(guideActive&&guideIndex!==null&&guideSteps[guideIndex].tab==='annual'){
    goAnnualStep(annualSteps.findIndex(step=>step.section===section&&step.title===section));
   }else setAnnualSection(section);
  }}>{section}</button>)}
 </nav>}
 <div className="bottom-bar">
  <nav aria-label="メインメニュー">
   {editing?<button disabled={busy} onClick={()=>opened?.roster===roster&&!stale?leaveHistory():setCancelHistory(true)}>履歴へ戻る</button>:
   <button type="button" aria-label="使い方ナビ" aria-pressed={guideActive} onClick={()=>{setWelcome(false);setHelp(true)}}><HelpCircle size={19} aria-hidden="true"/><NavText label="使い方ナビ"/></button>}
   {([['roster',CalendarDays,'勤務表'],['hope',Leaf,'希望休・指定勤'],['settings',SlidersHorizontal,'配置設定'],['annual',BookOpen,'休暇集計']] as const).filter(([key])=>!editing||key==='roster'||key==='hope').map(([key,Icon,label])=>(
    <button type="button" key={key} aria-label={label} aria-current={tab===key?'page':undefined} className={tab===key?'active':''} onClick={()=>{endGuide();setTab(key)}}>
     <Icon size={19} aria-hidden="true"/><NavText label={label}/>
    </button>
   ))}
   <button type="button" disabled={busy||!hydrated||!!loadError} onClick={run}>
    {busy?<LoaderCircle size={19} aria-hidden="true" className="spin"/>:<Sparkles size={19} aria-hidden="true"/>}
    {busy?'作成中…':<NavText label="自動生成"/>}
   </button>
  </nav>
 </div>
 <main>
 <div className="content" key={active.id}>
 {welcome&&!guideActive&&!editing&&<section className="setup-path journey-welcome"><div><strong>初めての勤務表を作りましょう</strong><p>班と期間の設定から、勤務表の作成まで順番に案内します。</p></div><button className="button primary" onClick={()=>openGuideStep(0)}>ナビを始める</button><button className="journey-stop" onClick={()=>setWelcome(false)}>閉じる</button></section>}
 {guideRunning&&<SetupPath steps={guideSteps} current={guideIndex} journey={journey} skip={skipNext} go={i=>openGuideStep(i)} stop={endGuide}/>}
 {guideRunning&&guideIndex!==null&&tab!=='annual'&&!help&&!busy&&<section className="journey-hint">
  <strong>{guideIndex+1} / 7　{guideSteps[guideIndex].title}</strong>
  <p>{guideSteps[guideIndex].hint}</p>
  {tab==='settings'&&<button className="button secondary" onClick={()=>advanceGuide(guideIndex,false)}>この画面を確認して次へ</button>}
  {guideIndex===1&&annualWarnings.length>0&&<p role="alert">{annualWarnings[0]}</p>}
  {guideIndex===0&&(!validStart||!validDays)&&<p role="alert">開始日は日曜日、期間は14〜28日間で設定してください。</p>}
  {tab==='settings'?<SettingsFieldGuide key={active.id+setting} setting={setting} index={fieldIndex} setIndex={setFieldIndex}
   onBack={guideIndex?()=>openGuideStep(guideIndex-1,0,journey.only):undefined} onNext={()=>advanceGuide(guideIndex,false)}
   onPass={()=>advanceGuide(guideIndex,true)} onList={()=>setHelp(true)}/>:tab==='roster'?<RosterButtonGuide recordReason={stale?'設定が変わったため、勤務表を再作成してください。':!roster?'先に勤務表を作成してください。':!roster.verified?'未成立の案は記録できません。条件を見直して再作成してください。':''} weekLockReason={lockUnavailable||(!days.slice(0,7).every(locked)?captureUnavailable:'')} index={fieldIndex} setIndex={setFieldIndex} onBack={()=>openGuideStep(guideIndex-1,0,journey.only)} onFinish={pass=>advanceGuide(guideIndex,pass)} onList={()=>setHelp(true)}/>:null}
 </section>}
 {editing?<section className="settings-card annual-edit"><b>勤務表履歴 · {active.name}　案{(opened?.option??0)+1}</b>
  <p>修正後は自動生成し、採用する案を選んで「上書き保存」を押してください。編集中の変更は画面を閉じると破棄されます。</p></section>:teamSelector}
 <AlertDialog open={cancelHistory} onOpenChange={setCancelHistory}><AlertDialogContent className="delete-confirmation">
  <AlertDialogTitle>履歴の修正を破棄して戻りますか？</AlertDialogTitle>
  <AlertDialogDescription>上書き保存する前の変更が失われます。</AlertDialogDescription>
  <AlertDialogFooter><AlertDialogCancel>編集を続ける</AlertDialogCancel><AlertDialogAction onClick={leaveHistory}>破棄して戻る</AlertDialogAction></AlertDialogFooter>
 </AlertDialogContent></AlertDialog>
 <section className="page-heading"><div><h1>{headline}<span className="title-dot">.</span></h1></div>{tab!=='annual'&&<div className="heading-actions"><button className="button secondary" data-roster-guide="print" onClick={printRoster}><Printer size={16}/> 印刷・PDF出力</button><button className="button secondary" data-roster-guide="csv" onClick={csv}><Download size={16}/> CSV出力</button><button className="button primary" disabled={busy||!hydrated||!!loadError} data-roster-guide="generate" onClick={run}>{busy?<LoaderCircle size={17} className="spin"/>:<Sparkles size={17}/>} {busy?'作成中…':'3案を自動作成'}</button></div>}</section>
 {loadError&&<div className="alert error"><div><p>{loadError}</p><div className="recovery-actions">{recoveryData!==undefined&&<button className="button secondary" onClick={()=>download('勤務表_保存データ退避.json',JSON.stringify(recoveryData,null,2),'application/json')}>保存データを退避</button>}<button className="button secondary" onClick={()=>window.location.reload()}>再読み込み</button><button className="button secondary" disabled={readingBackup||restoring} onClick={()=>{setTab('settings');setSetting('backup');recoveryFile.current?.click()}}>バックアップから復元</button><input hidden ref={recoveryFile} type="file" accept=".json,application/json,text/json" onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void restore(file)}}/></div></div></div>}
 {saveError&&<div className="alert error" role="alert"><div><p>{saveError}</p><div className="recovery-actions"><button type="button" className="button secondary" onClick={retrySave}>保存を再試行</button><button type="button" className="button secondary" onClick={exportBackup}>JSONを保存</button></div></div></div>}
 {error&&<div className="alert error"><AlertCircle size={19}/><div><strong>設定を確認してください</strong><pre>{flexibleRestDisplay(error)}</pre></div><button onClick={()=>setError('')} aria-label="閉じる"><X size={16}/></button></div>}
 {tab==='roster'&&!busy&&(generationError||(!stale&&isReview))&&
  <FailureSummary key={active.id} retrySeconds={retrySeconds} onRetry={inputsDisabled?undefined:()=>generate(undefined,undefined,retrySeconds)} onApply={({cfg:next,roster:verified,label})=>{
   if(inputsDisabled||!verified.verified)return;
   setCfg(next);setRosters([verified]);setSnapshot(JSON.stringify(next));setOption(0);
   setSummary('修正後の検証済み勤務表：'+label);setTrial(null);setGenerationError(null);
   setError('');setNotice('修正と検証済みの勤務表を反映しました。');
  }} cfg={cfg} diagnostic={failureDiagnostic} reason={generationError?.message??reviewReason} failureKind={generationError?generationError.failureKind:roster?.failureKind}
   onTrial={inputsDisabled?undefined:generate} onOpen={inputsDisabled?undefined:openRepairTarget} onDismiss={generationError?()=>setGenerationError(null):undefined}/>}
 {trial&&trial.team===active.id&&trial.base===JSON.stringify(cfg)&&<section className="settings-card"><h2>この変更で成立を確認しました</h2><p>{flexibleRestDisplay(trial.label)}</p>{trial.options.map((r,i)=><div key={i}><details><summary>案{i+1}の変更箇所</summary>{roster?r.values.map((row,p)=><p key={p}>{row.flatMap((value,d)=>value!==roster.values[p]?.[d]?[cfg.staff[p].name+' '+dayLabel(cfg.startNum+d)+' '+restLabelForDisplay(roster.values[p]?.[d]??'空欄')+' → '+restLabelForDisplay(value)]:[]).join('、')}</p>):'比較対象の勤務表はありません。'}</details><button onClick={()=>{setCfg(trial.cfg);setRosters(trial.options);setOption(i);setSnapshot(JSON.stringify(trial.cfg));setSummary('修正後の検証済み勤務表');setGenerationError(null);setTrial(null)}}>案{i+1}を反映</button></div>)}<button onClick={()=>setTrial(null)}>戻る</button></section>}
 {busy&&<div className="alert"><LoaderCircle className="spin" size={19}/><div><strong>{progress}</strong><p>条件によって数分かかる場合があります。成立した案、または不成立箇所を示す確認用勤務表を作成します。</p></div><button className="button secondary" onClick={stop}>中止</button></div>}
 {!validStart&&<div className="alert error">勤務開始日は日曜日を選択してください。配置設定の開始日を修正してください。</div>}{!validDays&&<div className="alert error">作成期間は14～28日に設定してください。</div>}
 {tab==='annual'&&hydrated&&!loadError&&<AnnualRecords key={active.id+':'+year+annualSection} year={year} setYear={setYear} team={active.name}
  navigation={!help&&guideRunning&&guideIndex!==null&&guideSteps[guideIndex].tab==='annual'?{
   index:fieldIndex,go:goAnnualStep,finish:pass=>advanceGuide(guideIndex,pass),list:()=>setHelp(true)
  }:undefined}
  archive={active.annual} staff={cfg.staff} section={annualSection} onChange={setAnnual} onOpen={showHistory}/>}
 {tab==='roster'&&<>
 <section className="roster-panel"><div className="panel-top"><div className="month-heading"><span className="calendar-square"><CalendarDays size={21}/></span><div><h2>{startDate.getUTCFullYear()}年 <b>{startDate.getUTCMonth()+1}</b>月 <span className="period-label">（{dayLabel(cfg.startNum)}〜{startDate.getUTCFullYear()!==dateFromDay(cfg.endNum).getUTCFullYear() && dateFromDay(cfg.endNum).getUTCFullYear()+'年'}{dayLabel(cfg.endNum)}）</span></h2><p>担務指定表 <span>·</span> {cfg.staff.length}名の勤務を表示</p></div></div><button disabled={editing} data-roster-guide="period" className="button subtle" onClick={()=>{setTab('settings');setSetting('basic')}}>期間を変更 <ChevronRight size={14}/></button></div>
 <div className="table-toolbar"><div data-roster-guide="options" className="option-tabs" role="group" aria-label="勤務表の案">{rosters.map((_,i)=><button type="button" key={i} aria-pressed={option===i} onClick={()=>setOption(i)}>案{opened&&opened.roster===rosters[i]?opened.option+1:i+1}</button>)}{!rosters.length&&<span>勤務表を作成してください</span>}</div><div className="table-filters">
 <RecordButton team={active.name} archive={active.annual} editing={editing}
  entry={!inputsDisabled&&validDays&&validStart&&!stale&&roster?.verified===true?{cfg,roster,option:recordOption}:undefined}
  onSave={next=>{
   setAnnual(next);
   if(guideRunning&&guideIndex===5){updateJourney(j=>({...j,done:[...new Set([...j.done,5])],passed:j.passed.filter(i=>i!==5)}));openGuideStep(6,annualSteps.findIndex(x=>x.title==='年間集計'),journey.only)}
   if(editing)leaveHistory();else {setYear(fiscalYear(cfg.startNum));setAnnualSection('年間集計')}
   setNotice('勤務表を休暇集計に反映しました。');
  }}/>
</div></div>
 {roster&&(roster.verified===false||roster.changedCells!=null||roster.strongPriority)&&<div className="option-detail">
  {roster.verified===false&&<strong>未成立・確認用</strong>}
  {roster.changedCells!=null&&<span>前回の表示案から{roster.changedCells}マス変更</span>}
  {roster.strongPriority&&<span title={`回避希望に反する配置 ${roster.strongPriority.avoidedMisses}件`}>優先度100の配置希望を{roster.strongPriority.matched}件反映</span>}
 </div>}
 {isReview&&<div className="review-banner" role="status"><AlertCircle size={20}/><div><strong>未成立・確認用勤務表</strong><p>仮配置に残った確認事項は勤務表の下に表示します。CSV・印刷にも未成立と表示します。</p></div></div>}
 {stale&&<div className="stale-banner"><AlertCircle size={15}/>{hasHolidayCancellation?'前回の勤務表に祝日の廃休があります。自動作成で更新してください。':'設定の変更があります。表示中は前回の勤務表です。自動作成で更新してください。'}</div>}
 {roster?.verified&&roster.extra&&<p className="small-hint">{roster.extra}</p>}
 {weekLockReason&&<p id="week-lock-reason" className="info-box" role="status"><strong>週の固定：</strong>{weekLockReason}</p>}
 <TableViewport title="勤務表"><table className="roster-table"><thead>
 <tr className="week-lock-row"><th className="staff-col">週の固定</th>{Array.from({length:weeks},(_,i)=>{
  const target=days.slice(i*7,i*7+7),all=target.every(locked),partial=!all&&target.some(locked);
  return <th key={i} colSpan={target.length}><label data-roster-guide="week" className="week-lock"><input type="checkbox" checked={all} ref={node=>{if(node)node.indeterminate=partial}} aria-describedby={lockUnavailable||(!all&&!canCapture)?'week-lock-reason':undefined} disabled={!!lockUnavailable||(!all&&!canCapture)} aria-label={`第${i+1}週の配置を固定`} onChange={()=>toggleDates(target)}/>第{i+1}週</label></th>
 })}<th colSpan={3}>固定 {days.filter(locked).length}日</th></tr>
 <tr><th className="staff-col">職員名 <span>{people.length}名</span></th>{visible.map(({n,j})=>{let d=dateFromDay(n),w=d.getUTCDay();return <th key={j} className={cfg.hol.includes(n)||w===0?'sunday date-red-col':w===6?'saturday':''}><label data-roster-guide="day" className="day-lock"><b>{d.getUTCDate()}</b><span>{cfg.hol.includes(n)?'祝':'日月火水木金土'[w]}</span><input type="checkbox" checked={locked(n)} aria-label={dayLabel(n)+'の配置を固定'} disabled={busy||!hydrated||!!loadError||(!locked(n)&&!canCapture)} onChange={()=>toggleDates([n])}/></label></th>})}<th className="sum-col">勤務<br/>日数</th><th className="sum-col" style={{whiteSpace:"nowrap"}} title="作成期間全体の非番数／週休数">非番<br/>/<br/>週休</th><th className="sum-col" style={{whiteSpace:"nowrap"}} title="作成期間全体の年休・計年の合計日数／特休日数">年休計年<br/>/<br/>特休</th></tr></thead><tbody>{people.map(p=><tr key={p.i}><td className="staff-col"><div className="roster-person"><span className={'person-avatar tone'+p.i%4}>{p.name.slice(0,1)}</span><b>{p.name}</b>{roster&&p.kind!=='応援要員'&&<small className="rest-counts">{(['廃休','買上'] as const).map(kind=><span key={kind}>{kind}<strong>{Object.entries(roster.extraRestUses??{}).filter(([key,use])=>key.startsWith(p.i+':')&&use.kind===kind).length}</strong></span>)}</small>}</div></td>{visible.map(({n,j})=>{let v=roster?.values[p.i]?.[j]||'',label=v==='年休'&&p.kind==='本務者'?'計年':restLabelForDisplay(v),restLabel=roster?.extraRestLabels?.[p.i+':'+j];const pending=pendingCellLabel(p.i,j);return <td key={j} className={redDateColumn(n,cfg.hol)}><button disabled={busy||!hydrated||!!loadError||p.kind==='応援要員'} onClick={()=>setInputTarget({person:p.i,day:n})} data-roster-guide="cell" className={'duty-chip '+(pending?'pending-input ':'')+(roster?.issueCells?.[p.i+':'+j]?'review-cell ':'')+(cfg.duty.includes(v)&&!restLabel?'hope-auto':scheduleCellTone(v,!!restLabel))} title={p.kind==='応援要員'?'希望休・指定勤から指定してください':`${p.name} ${dayLabel(n)} ${label}${pending?'／次回の指定：'+pending:''}：クリックで希望を指定`}>{pending?<span className="pending-stack"><span aria-hidden="true" className="pending-size">週休<br/>104</span><span className="pending-lines"><span>{[restLabel,label||'—'].filter(Boolean).join('・')}</span><strong>{pending}</strong></span></span>:<>{restLabel&&<>{restLabel}<br/></>}{label||(p.kind==='応援要員'?'':'—')}{cfg.hope[p.i]?.[j]&&<i/>}</>}</button></td>})}<td className="sum-col count">{roster?.values[p.i]?.filter(v=>v&&!rest(v)).length??'—'}</td><td className="sum-col count muted">
 {roster?.values[p.i] ? ['非番','週休'].map(kind=>roster.values[p.i].filter(v=>v===kind).length).join('／') : '—'}
</td><td className="sum-col count muted">
 {roster?.values[p.i] ? [
  roster.values[p.i].filter(v=>v==='年休'||v==='計年').length,
  roster.values[p.i].filter(v=>v==='特別休').length
 ].join('／') : '—'}
</td></tr>)}</tbody><tfoot><tr className="reduced-duty-row"><th scope="row" className="staff-col">減区（担務）</th>{visible.map(({n,j})=>{const reduced=[...new Set(cfg.keqRaw.filter((r:any)=>r.num===n).flatMap((r:any)=>splitDutyAreas(r.areas)).filter((d:string)=>cfg.duty.includes(d)))];return <td key={j} className={redDateColumn(n,cfg.hol)} aria-label={`${iso(n)}の減区：${reduced.join('・')||'なし'}`}>{reduced.length?<div className="reduced-duty-list">{reduced.map(d=><span key={d}>{d}</span>)}</div>:<span className="muted">—</span>}</td>})}<td colSpan={3}/></tr><tr><td className="staff-col">勤務人数 / 必要担務</td>{visible.map(({n,j})=>{const required=new Set([...dutiesForDay(cfg,n).required,...cfg.extraRaw.filter((r:{num:number;dutyIndex?:number})=>r.num===n&&r.dutyIndex!=null).map((r:{dutyIndex?:number})=>r.dutyIndex)]).size;const count=roster?.values.filter(r=>r[j]&&!rest(r[j])&&r[j]!=='研修'&&r[j]!=='出張').length;const assigned=roster?.values.filter(r=>cfg.duty.includes(r[j])).length;return <td key={j} className={redDateColumn(n,cfg.hol)} title="勤務人数は担務・補助の合計です。出張・研修・休暇は集計対象外です。"><span className={stale?'muted':assigned===required?'coverage-ok':'coverage-bad'}>{count??'—'}<small>/{required}</small></span></td>})}<td colSpan={3}/></tr></tfoot></table></TableViewport>
 <div className="table-footer"><div className="legend"><span><i className="dot hope-rest"/>休日系</span><span><i className="dot hope-auto"/>担務</span><span><i className="dot hope-duty"/>補助</span><span><i className="dot hope-other"/>出張・研修</span><span><i className="dot hope-staffing-rest"/>買上・廃休</span></div><span className="small-hint">赤い下段は次回の指定です。セルを選ぶと編集できます</span></div></section>
 <section className="stats-grid"><article><span className="stat-icon green"><Users size={19}/></span><div><label>登録職員</label><strong>{cfg.staff.length}<small>名</small></strong></div><span className="stat-caption">{active.name}</span></article><article><span className="stat-icon amber"><CalendarDays size={19}/></span><div><label>作成期間</label><strong>{validDays?nd:'—'}<small>日間</small></strong></div><span className="stat-caption">{dayLabel(cfg.startNum)} – {dayLabel(cfg.endNum)}</span></article><article><span className="stat-icon blue"><Leaf size={19}/></span><div><label>入力済みの希望</label><strong>{hopeCount}<small>件</small></strong></div><button data-roster-guide="hope" className="text-link" onClick={()=>setTab('hope')}>希望を入力 <ArrowUpRight size={14}/></button></article><article><span className="stat-icon violet"><ShieldCheck size={19}/></span><div><label>勤務表の状態</label><strong className="stat-state">{stale?'再作成待ち':roster?(isReview?'未成立・確認用':'検証済み'):'未作成'}</strong></div><span className="stat-caption">{stale?'設定が変更されています':`${rosters.length}案を比較できます`}</span></article></section>
 <section className="below-grid"><article className="validation-card"><div className="card-title"><ShieldCheck size={19}/><h3>配置ルールのチェック</h3><span className={'status-badge '+(stale?'pending':'')}>{stale?'再作成待ち':roster?(isReview?'未成立・要確認':'最終検証済み'):'未作成'}</span></div><div className="rule-list">{['希望休・指定勤を保持','年休・計年は土日に配置しない','通常は最大5連勤（増員対象の週内のみ6連勤、応援要員は対象外）','必要担務の充足・担当可否を確認'].map(t=><div key={t}>{isReview?<AlertCircle size={16}/>:<CheckCheck size={16}/>} {isReview?'要確認：':''}{t}</div>)}</div><p className="muted fine">翌日の配慮・休日パターンは努力目標です。</p></article></section>
 {roster&&<details className="diagnostics"><summary>作成結果・配慮の詳細 <ChevronDown size={14}/></summary><pre>{flexibleRestDisplay(`${summary}${roster.leaveSummary||''}${roster.strongPriority?`\n優先度100：配置希望の反映 ${roster.strongPriority.matched}件｜回避希望に反する配置 ${roster.strongPriority.avoidedMisses}件`:''}${roster.pattern}${(roster.night||'').replace(/(^|\n)(夜の翌日配慮|遅番の配慮)(?=：)/g,'$1翌日の配慮')}${roster.extra}`.trimStart())}</pre></details>}</>}
 {tab==='hope'&&<section className="settings-card">
  <div className="section-title"><details className="section-help"><summary><h2>希望休・指定勤</h2><span className="section-help-arrow" aria-hidden="true">▶︎</span></summary>
   <p>職員のマスで希望休・指定勤・廃休・買上を、日付の見出しを開くと、その日の増員を登録できます。</p></details>
   <ClearInputsControl detail="希望休・指定勤を「自動」に戻します。" key={active.id+'-'+cfg.startNum+'-'+cfg.endNum+'-'+hopeCount}
    count={hopeCount} team={active.name} from={iso(cfg.startNum)} to={iso(cfg.endNum)}
    reason={!hydrated?'データを読み込み中です。':loadError?'端末の保存状態を確認してください。':busy?'勤務表を作成中です。':!hopeCount?'クリアする入力はありません。':''} onClear={clearHopeInputs}/>
  </div>
  <p className="unified-input-hint">日付をタップして配置の余裕を確認・増員を登録</p>
  <div className="hope-legend" aria-label="指定内容の色分け"><span className="hope-rest">休日系</span><span className="hope-duty">担務・補助</span><span className="hope-other">出張・研修</span><span className="hope-staffing-rest">廃休・買上</span><span className="hope-auto">自動配置（未指定）</span></div>
  <UnifiedInputTable key={cfg.startNum+'-'+cfg.endNum} cfg={cfg} days={days} disabled={inputsDisabled} initialDay={inputTarget?.day}
   guide={guideRunning&&!help&&guideIndex===hopeGuideIndex&&!inputTarget?{index:fieldIndex,onNext:nextHopeStep,onBack:()=>fieldIndex>0?setFieldIndex(fieldIndex-1):openGuideStep(skipNext?2:3,0,journey.only),onList:()=>setHelp(true),onPass:()=>advanceGuide(hopeGuideIndex,true)}:undefined}
   roster={!stale&&roster?.verified!==false?roster:undefined}
   onFullRest={setFullRest} onRelease={releaseFullRest} onStaff={(person,day)=>setInputTarget({person,day})} onDay={day=>setInputTarget({day})}/>
  <section className="unified-extra-tools"><h3>増員の一括クリア・期間外の設定</h3>
   {adjustmentClearControl('extraRaw','増員（欠員を含む）',extraCounts.clearable)}
   {extraCounts.protected>0&&<p className="fine muted">勤務表を固定した日の設定 {extraCounts.protected} 件は一括クリアの対象外です。</p>}
   {[...new Set(cfg.extraRaw.filter(row=>!days.includes(row.num)).map(row=>row.num))].sort((a,b)=>a-b).map(day=>
    <button type="button" className="button secondary" key={day} disabled={inputsDisabled} onClick={()=>setInputTarget({day})}>{iso(day)}</button>)}
  </section>
 </section>}
 {tab==='settings'&&<>
 {setting==='basic'&&<section data-guide-settings className="settings-card"><div className="section-title"><div><h2>基本設定</h2><p>添付コードの初期値を反映しています。黄色の欄を編集できます。</p></div></div><div className="form-grid"><label>開始日（日曜日）<DatePicker startNum={cfg.startNum} label="開始日" value={cfg.startNum} holidays={cfg.hol} min={3} sundayOnly onChange={day=>changePeriod('startNum',day)}/></label><label>終了日<DatePicker startNum={cfg.startNum} label="終了日" value={cfg.endNum} holidays={cfg.hol} min={cfg.startNum+13} max={cfg.startNum+27} onChange={day=>changePeriod('endNum',day)}/></label><label>作成日<DatePicker startNum={cfg.startNum} label="作成日" value={cfg.createNum} holidays={cfg.hol} onChange={day=>field('createNum',day)}/></label><label>計画年休の標準回数<input type="number" min={0} max={4} value={cfg.nLeave} onChange={e=>field('nLeave',+e.target.value)}/><small>「職員別設定」での指定を優先。標準を選んだ職員に適用</small></label><label>探索時間上限（秒）<input key={active.id+':'+searchLimitSeconds(cfg)} type="number" inputMode="numeric" min={1} max={300} step={1} defaultValue={searchLimitSeconds(cfg)} onBlur={e=>{
  const input=e.currentTarget;
  const next=searchLimitSeconds({searchLimitSeconds:input.valueAsNumber});
  input.value=String(next);
  if(next!==searchLimitSeconds(cfg))field('searchLimitSeconds',next);
 }} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}/></label><label>補助を寄せたい曜日<select value={cfg.prefDow} onChange={e=>field('prefDow',+e.target.value)}>{['指定なし','月','火','水','木','金'].map((v,i)=><option value={i} key={i}>{v}</option>)}</select></label><fieldset className="rest-interval">
  <legend>単休（飛び石）：休日の間に空ける日数</legend>
  <div className="rest-interval-row">
   <label>最小<input aria-label="休日の間に空ける最小日数" type="number" min={1} max={5} value={cfg.patMin} onChange={e=>field('patMin',+e.target.value)}/></label>
   <span aria-hidden="true">〜</span>
   <label>最大<input aria-label="休日の間に空ける最大日数" type="number" min={1} max={5} value={cfg.patMax} onChange={e=>field('patMax',+e.target.value)}/></label>
  </div>
 </fieldset>
 <section className="rest-count-settings" aria-labelledby="rest-count-heading">
  <h3 id="rest-count-heading">廃休買上回数</h3>
  <p className="fine muted">作成期間全体での1人あたりの上限です。空欄はおまかせ、0回は使用しません。区分未指定の職員には、従来の共通設定が適用されます。</p>
  {(['本務者','非常勤'] as const).map(staffKind=>{
   const targets=restTargetsFor(cfg,staffKind);
   return <fieldset className="rest-count-group" key={staffKind}>
    <legend>{staffKind}</legend>
    <div className="form-grid rest-count-fields">{(['廃休','買上'] as const).map(kind=><label key={kind}>{kind}の上限
     <input aria-label={staffKind+'の'+kind+'の上限（1人あたり）'} type="number" min="0" max={restLimits[kind]} step="1" inputMode="numeric" placeholder="おまかせ"
      value={targets[kind]==null?'':Math.min(targets[kind],restLimits[kind])} disabled={inputsDisabled}
      onChange={e=>{
       const input=e.currentTarget;
       if(!input.validity.valid)return;
       const value=input.value===''?undefined:input.valueAsNumber;
       if(value!==undefined&&!Number.isSafeInteger(value))return;
       edit(next=>{
        const limits={...restTargetsFor(next,staffKind)};
        if(value===undefined)delete limits[kind];
        else limits[kind]=value;
        next.restTargetsByStaffKind={...next.restTargetsByStaffKind,[staffKind]:limits};
       });
      }}/>
    </label>)}</div>
   </fieldset>;
  })}
  {targetIssue(cfg)&&<p role="alert">{targetIssue(cfg)}</p>}
 </section>
 <div className="date-picker-pair"><DateListCalendar key={cfg.startNum} title="祝日" hint="勤務表で祝日として扱う日を選択します。" values={cfg.hol} startNum={cfg.startNum} onChange={v=>field('hol',v)}/><SupportCalendar key={active.id} cfg={cfg} disabled={inputsDisabled} onEdit={edit}/></div></div><div className="reduction-settings">
  <ReductionCalendar key={active.id} cfg={cfg} disabled={inputsDisabled} onEdit={edit}/>
  <div className="reduction-clear">
   {adjustmentClearControl('keqRaw','欠区',reductionCounts.clearable)}
   {reductionCounts.protected>0&&<p className="fine muted">勤務表を固定した日の設定 {reductionCounts.protected} 件は一括クリアの対象外です。</p>}
  </div>
 </div><h3 className="subheading">優先度の強さ</h3><div className="form-grid">{(['d','a','h'] as const).map((k,q)=><label key={k}>{['入りたい担務','避けたい担務','補助'][q]}（1級 / 2級 / 3級）<div className="weight-row">{cfg.prioW[k].map((v,i)=><input aria-label={`${['入りたい担務','避けたい担務','補助'][q]} ${i+1}級の強さ`} aria-describedby={`priority-${k}-range`} type="number" min={1} max={100} step={1} key={i} value={k==='h'?v/50:v} onChange={e=>edit(n=>{n.prioW[k][i]=+e.target.value*(k==='h'?50:1)})}/>)}</div><small id={`priority-${k}-range`} className="priority-range">1〜100の整数。100は{k==='a'?'可能な限り避ける':k==='h'?'可能な限り配置（マイナスは回避）':'可能な限り配置'}。</small></label>)}</div></section>}
 {setting==='staff'&&<section data-guide-settings className="settings-card"><div className="section-title"><details className="section-help"><summary><h2>職員別設定（{cfg.staff.length} / {MAX_STAFF}人）</h2><span className="section-help-arrow" aria-hidden="true">▶︎</span></summary><p>年休・計年は手入力と表固定の分を含めて数えます。「おまかせ」は週休・非番で足りない分を年休にします。手入力と合わせて設定を超えるときは、固定の有無にかかわらず作成前に確認します。年休は個人設定を優先し、標準の場合は基本設定の回数を使います。増員後も設定回数まで年休を優先し、担務の交代も含めて余剰要員を年休へ回します。増員・固定指定の補助は保護します。担当可否は空欄＝不可、0＝可能、1〜3＝入りたい、−1〜−3＝避けたい。休日パターンは年休・計年を含む作成期間全体の希望です。二連休はちょうど2日続く休みを、単休は休みが続かない配置を優先します。単休の間隔は基本設定で調整できます。</p></details><AlertDialog>
  <AlertDialogTrigger asChild><button type="button" className="button secondary" disabled={!canAddStaff}><Plus size={16}/>職員追加</button></AlertDialogTrigger>
  <AlertDialogContent className="delete-confirmation">
   <AlertDialogTitle>職員を追加しますか？</AlertDialogTitle>
   <AlertDialogDescription>「{active.name}」に職員を1人追加します。</AlertDialogDescription>
   <AlertDialogFooter>
    <AlertDialogCancel>キャンセル</AlertDialogCancel>
    <AlertDialogAction disabled={!canAddStaff} onClick={addStaff}>追加する</AlertDialogAction>
   </AlertDialogFooter>
  </AlertDialogContent>
 </AlertDialog></div><p className="fine">応援要員は「希望休・指定勤」で指定した担務だけに入り、ほかの日は空欄です。全担務を指定でき、休暇や補助は入りません。<br/>年休・計年は手入力を含む目標回数です。固定すると合計が設定回数に届かない場合は未成立になります。手入力と「おまかせ」に必要な年休が設定を超える場合は、作成前に確認します。</p>{annualWarnings.map((message,i)=><p key={i} role="status" className="info-box">{message}</p>)}<TableViewport title="職員別設定の一覧（氏名列・見出し行固定）" className="staff-config-scroll"><table className="config-table"><thead><tr><th scope="col">氏名</th><th scope="col" className="staff-detail-column staff-group-column">班</th><th scope="col" className="staff-detail-column">区分</th><th scope="col" className="staff-detail-column">年休</th><th scope="col" className="staff-detail-column">休日パターン</th><th scope="col" className="staff-detail-column">翌日の配慮</th><th scope="col" className="staff-detail-column">補助</th>{cfg.duty.map(d=><th className="staff-duty-column" key={d}>{d}</th>)}<th>削除</th></tr></thead><tbody>{cfg.staff.map((p,i)=><tr key={i}><td><StaffNameInput key={p.annualId??i} staff={cfg.staff} index={i} onSave={name=>setStaff(i,'name',name)}/></td><td className="staff-detail-column staff-group-column"><input aria-label={`${p.name}の班`} value={active.name} readOnly title={active.name}/></td><td className="staff-detail-column"><select aria-label={`${p.name}の区分`} value={p.kind} onChange={e=>setStaff(i,'kind',e.target.value)}><option value="">指定なし</option><option>本務者</option><option>非常勤</option><option>応援要員</option></select></td><td className="staff-detail-column"><select disabled={p.kind==='応援要員'} className="annual-leave-select" aria-label={`${p.name}の年休`} data-guide-number="annual" data-numeric-guide value={p.leave} onChange={e=>{const count=Number(e.target.value);edit(n=>{n.staff[i].leave=count;if(count<0)delete n.staff[i].leaveFixed})}}><option value={-1}>標準</option>{Array.from({length:21},(_,n)=>n).map(n=><option value={n} key={n}>{n}</option>)}</select><label className="annual-count-lock"><input disabled={p.kind==='応援要員'} type="checkbox"  aria-label={`${p.name}の年休回数を固定`} checked={p.kind!=='応援要員'&&p.leaveFixed===true} onChange={e=>{const fixed=e.currentTarget.checked;edit(n=>{const person=n.staff[i];if(fixed){if(person.leave<0)person.leave=n.nLeave;person.leaveFixed=true}else delete person.leaveFixed})}}/>回数固定</label></td><td className="staff-detail-column"><select disabled={p.kind==='応援要員'} aria-label={`${p.name}の休日パターン`} value={p.pat} onChange={e=>setStaff(i,'pat',Number(e.target.value))}><option value={0}>指定なし</option><option value={1}>二連休</option><option value={2}>単休</option></select></td><td className="staff-detail-column"><select disabled={p.kind==='応援要員'} aria-label={`${p.name}の翌日の配慮`} value={p.nightAfter?'適用':'指定なし'} onChange={e=>setStaff(i,'nightAfter',e.target.value==='適用')}><option>指定なし</option><option>適用</option></select></td><td className="staff-detail-column"><select disabled={p.kind==='応援要員'} aria-label={`${p.name}の補助優先度`} data-guide-number="support" data-numeric-guide value={p.hojo} onChange={e=>setStaff(i,'hojo',+e.target.value)}>{[-3,-2,-1,0,1,2,3].map(v=><option key={v}>{v}</option>)}</select></td>{cfg.duty.map((d,j)=><td className="staff-duty-column" key={j}><select disabled={p.kind==='応援要員'} className={p.kind==='応援要員'||p.ok[j]?'can-do':'cannot-do'} aria-label={`${p.name}の${d}担当可否・優先度`} data-guide-number="duty" data-numeric-guide value={p.kind==='応援要員'?0:p.ok[j]?p.pri[j]:'no'} onChange={e=>edit(n=>{n.staff[i].ok[j]=e.target.value!=='no';n.staff[i].pri[j]=e.target.value==='no'?0:+e.target.value})}><option value="no">—</option>{[-3,-2,-1,0,1,2,3].map(v=><option key={v}>{v}</option>)}</select></td>)}<td><button type="button" className="icon-btn" disabled={busy||!hydrated||!!loadError||cfg.staff.length<=1} title={cfg.staff.length<=1?'職員は1人以上残してください。':undefined} aria-label={`${p.name}を削除`} onClick={e=>requestDeletion('staff',i,e.currentTarget)}><X size={15}/></button></td></tr>)}</tbody></table></TableViewport></section>}
 {setting==='duty'&&<section data-guide-settings className="settings-card"><div className="section-title"><details className="section-help"><summary><h2>曜日別の配置担務</h2><span className="section-help-arrow" aria-hidden="true">▶︎</span></summary><p>チェックした担務に1人ずつ配置します。曜日を追加すると、平日共通の設定をその曜日だけ上書きできます。祝日は曜日より優先します。担務は最大{MAX_DUTIES}種類まで登録できます（現在{cfg.duty.length}種類）。</p></details><AlertDialog>
  <AlertDialogTrigger asChild><button type="button" className="button secondary" disabled={!canAddDuty}><Plus size={16}/>担務追加</button></AlertDialogTrigger>
  <AlertDialogContent className="delete-confirmation">
   <AlertDialogTitle>担務を追加しますか？</AlertDialogTitle>
   <AlertDialogDescription>「{active.name}」に担務を1種類追加します。</AlertDialogDescription>
   <AlertDialogFooter>
    <AlertDialogCancel>キャンセル</AlertDialogCancel>
    <AlertDialogAction disabled={!canAddDuty} onClick={addDuty}>追加する</AlertDialogAction>
   </AlertDialogFooter>
  </AlertDialogContent>
 </AlertDialog></div>
 <label className="weekday-add">曜日を追加
  <select aria-label="曜日を追加" value="" disabled={weekdayOptions.every(day=>cfg.weekdayDuties?.[day])} onChange={e=>{
   const day=Number(e.target.value);
   if(weekdayOptions.includes(day))edit(n=>{n.weekdayDuties={...n.weekdayDuties,[day]:n.wd.slice()}});
  }}>
   <option value="" disabled>曜日を選択</option>
   {weekdayOptions.filter(day=>!cfg.weekdayDuties?.[day]).map(day=><option key={day} value={day}>{weekdayLabel(day)}</option>)}
  </select>
 </label>
 <TableViewport title="曜日別の配置担務（担務名列固定）" className="duty-config-scroll"><table className="duty-settings"><thead><tr><th>担務名</th><th>平日</th>{weekdayOptions.filter(day=>cfg.weekdayDuties?.[day]).map(day=>(
  <th key={day}>{weekdayLabel(day)}
   <button type="button" className="weekday-remove" aria-label={weekdayLabel(day)+'を平日共通に戻す'} onClick={()=>edit(n=>{delete n.weekdayDuties?.[day]})}>共通に戻す</button>
  </th>
 ))}<th>土曜日</th><th>日曜日</th><th>祝日</th><th>操作</th></tr></thead><tbody>{cfg.duty.map((d,i)=><tr key={i}><td><input aria-label={`担務${i+1}名称`} value={d} onChange={e=>edit(n=>{n.duty[i]=e.target.value})}/></td>{(['wd',...weekdayOptions.filter(day=>cfg.weekdayDuties?.[day]),'sat','sun','holDuty'] as const).map(k=><td key={k}><input type="checkbox" aria-label={`${d} ${typeof k==='number'?weekdayLabel(k):k}に配置`} checked={typeof k==='number'?!!cfg.weekdayDuties?.[k]?.[i]:cfg[k][i]} onChange={e=>edit(n=>{const flags=typeof k==='number'?n.weekdayDuties?.[k]:n[k];if(flags)flags[i]=e.target.checked})}/></td>)}<td><button type="button" className="duty-delete" disabled={busy||!hydrated||!!loadError||cfg.duty.length<=1} aria-label={`担務「${d}」を削除`} title={cfg.duty.length<=1?'担務は1種類以上残してください。':`担務「${d}」を削除`} onClick={e=>requestDeletion('duty',i,e.currentTarget)}>削除</button></td></tr>)}</tbody></table></TableViewport>{cfg.duty.length<=1&&<p className="fine muted">担務は1種類以上残してください。</p>}{deletedDuty&&deletedDuty.teamId===active.id&&deletedDuty.after===JSON.stringify(cfg)&&<div className="duty-undo"><span>「{deletedDuty.name}」を削除しました。</span><button type="button" className="button secondary" disabled={busy||!hydrated||!!loadError} onClick={undoDuty}><RotateCcw size={15}/>削除を元に戻す</button></div>}</section>}
 {setting==='next-day'&&<section className="settings-card" data-guide-settings>
  <div className="section-title">
   <details className="section-help">
    <summary><h2>翌日の配慮</h2><span className="section-help-arrow" aria-hidden="true">▶︎</span></summary>
    <p>元の担務ごとに、翌日の候補となる担務を選びます。休みは配置条件に応じて自動で候補になります。「職員別設定」で「適用」にした職員が対象です。</p>
   </details>
   <button type="button" className="button secondary" data-next-guide="配慮を追加" disabled={busy||!hydrated||!!loadError||nextRuleDuty<0}
    onClick={()=>edit(n=>{n.nextDayRules=[...nextDayRulesFor(n.duty,n.nextDayRules),{after:nextRuleDuty,next:[]}]})}><Plus size={16}/>配慮を追加</button>
  </div>
  {!nextDayRules.length&&<p className="empty-text">翌日の配慮は未設定です。</p>}
  <div className="next-day-rules">{nextDayRules.map((rule,i)=><div className="next-day-rule" key={i}>
   <div className="next-day-header">
    <label data-next-guide="元の担務">元の担務<select value={rule.after} disabled={busy||!hydrated||!!loadError} onChange={e=>{
     const after=Number(e.target.value);
     edit(n=>{n.nextDayRules=nextDayRulesFor(n.duty,n.nextDayRules).map((r,index)=>index===i?{...r,after}:r)});
    }}>{cfg.duty.map((name,index)=><option key={index} value={index} disabled={index!==rule.after&&nextDayRules.some(other=>other.after===index)}>{dutyLabel(name,index)}</option>)}</select></label>
    <button type="button" className="duty-delete" disabled={busy||!hydrated||!!loadError} aria-label={`${dutyLabel(cfg.duty[rule.after],rule.after)}の翌日の配慮を削除`} onClick={e=>requestDeletion('nextDayRules',i,e.currentTarget)}>削除</button>
   </div>
   <fieldset data-next-guide="翌日の担務" disabled={busy||!hydrated||!!loadError}>
    <legend>翌日の担務</legend>
    <div className="next-day-choices">{cfg.duty.map((name,index)=><label key={index}>
     <input type="checkbox" checked={rule.next.includes(index)} onChange={e=>{
      const checked=e.target.checked;
      edit(n=>{n.nextDayRules=nextDayRulesFor(n.duty,n.nextDayRules).map((r,k)=>k===i
       ?{...r,next:checked?[...r.next,index]:r.next.filter(d=>d!==index)}:r)});
     }}/>{dutyLabel(name,index)}
    </label>)}</div>
   </fieldset>
   {!rule.next.length&&<p className="fine muted">この設定は翌日の休みを優先します。</p>}
  </div>)}</div>
 </section>}
 {setting==='backup'&&<section className="settings-card">
  {backupGuide&&!help&&<SettingsFieldGuide setting="backup" index={0} setIndex={()=>{}} onNext={endGuide} onPass={endGuide} onList={()=>setHelp(true)}/>}
  <div className="section-title"><div><h2>保存・バックアップ</h2><p>入力はこのブラウザーのIndexedDBに自動保存されます。端末間の自動同期はありません。</p></div></div>
  <div className="backup-grid">
   <article>
    <Download size={25}/><h3>バックアップを保存</h3><p>全班の設定・希望休・勤務表・休暇集計・予定日数を保存します。共有メニューが開いた場合は「ファイルに保存」を選びます。</p>
    <div className="backup-actions">
     <button type="button" className="button primary" disabled={!hydrated||!!loadError} onClick={exportBackup}>JSONを保存</button>
     <button type="button" className="button secondary" disabled={!hydrated||!!loadError}
      aria-expanded={!!backupText} onClick={()=>setShowBackup(open=>!open)}>{backupText?'JSONを閉じる':'JSONを表示'}</button>
    </div>
    {backupText&&<div className="backup-text">
     <textarea ref={shownBackup} aria-label="バックアップJSON" readOnly value={backupText} rows={5} spellCheck={false}/>
     <button type="button" className="button secondary" onClick={copyBackup}>JSONをコピー</button>
    </div>}
   </article>
   <article>
    <FileUp size={25}/><h3>バックアップから復元</h3><p>一般公開版・非公開版の全班バックアップを読み込めます。</p>
    <label className="button secondary backup-file-button" data-disabled={busy||readingBackup}>
     <span>{readingBackup?'確認中…':'JSONファイルを選ぶ'}</span>
     <input type="file" aria-label="JSONファイルを選ぶ" accept=".json,application/json,text/json" disabled={busy||readingBackup}
      onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)void restore(file)}}/>
    </label>
    <details className="backup-text">
     <summary>JSONを貼り付けて読み込む</summary>
     <textarea ref={pastedBackup} aria-label="読み込むJSON" rows={5} spellCheck={false} placeholder="バックアップのJSON全文を貼り付け"/>
     <button type="button" className="button secondary" disabled={busy||readingBackup}
      onClick={()=>prepareBackup(pastedBackup.current?.value??'','貼り付けたJSON')}>貼り付けたJSONを確認</button>
    </details>
    {restoreTime&&<div className="backup-actions">
     <button type="button" className="button secondary" disabled={busy||readingBackup||restoring} onClick={reviewPrevious}>復元直前に戻す</button>
     <small>自動保存 {new Date(restoreTime).toLocaleString('ja-JP')}</small>
    </div>}
    {backupError&&<p className="backup-error" role="alert">{backupError}</p>}
   </article>
  </div>
  <div className="info-box"><span>ファイル操作が反応しない場合は、JSONのコピー・貼り付けを使ってください。</span></div>
 </section>}
 </>}
 {tab==='roster'&&isReview&&<section className="review-issues"><h2>最初の停止原因</h2><p className="review-stop">{flexibleRestDisplay(reviewReason)}</p><h2>確認用勤務表に残る確認事項</h2><p>{roster.reviewStage==='input'?'成立案を表示できないときに作成する仮の勤務表です。ここに残る連勤は、この入力では必ず連勤になることを意味しません。年休・振替休は必要担務と固定指定を守れる範囲で仮配置しています。':'人数不足、振替先不足、連勤上限など、表示中の勤務表の確認事項です。探索上限は、成立不能と確定したことを意味しません。'}{roster.reviewRepairs?` 休みの仮配置・移動を${roster.reviewRepairs}件行いました。`:''}</p><ul>{roster.issues?.filter(s=>!/^\[(停止原因|入力・探索|探索結果)\]/.test(s)).map((issue,i)=><li key={i}>{flexibleRestDisplay(issue)}</li>)}</ul></section>}
 {tab==='roster'&&failureDiagnostic&&<FailureTable diagnostic={failureDiagnostic}/>}
 <footer className="page-footer"><span><span className="footer-logo">✳</span> 勤務のアトリエ</span><span>ひとつの希望から、心地よいチームへ。</span><span>GitHub Pages版</span></footer></div>
 <div className="topbar"><span>GitHub Pages版 <ChevronRight size={14}/> <b>{headline}</b></span><div><button className="button secondary" disabled={editing||busy||!hydrated} onClick={()=>{endGuide();setTab('audit')}}>修正・検証</button><span className="save-indicator"><i/>{editing?'履歴を編集中':loadError||saveError?'保存できません':hydrated?(saved?'この端末に保存済み':'保存中…'):'読み込み中…'}</span><button className="icon-btn" disabled={editing} aria-label="使い方ナビ" aria-pressed={guideActive} onClick={()=>{setWelcome(false);setHelp(true)}}><HelpCircle size={19}/></button><span className="avatar">S</span></div></div>
 </main>
 <div id="guide-dock"/>
 <AlertDialog open={annualExtras!==null} onOpenChange={open=>{if(!open)setAnnualExtras(null)}}>
  <AlertDialogContent className="delete-confirmation annual-confirmation">
   <AlertDialogTitle>年休・計年の設定確認</AlertDialogTitle>
   <AlertDialogDescription>希望休を優先すると年休・計年が設定回数を超えます。「おまかせ」は週休・非番で足りない分だけ年休にします。今回だけ次の回数で作成しますか？</AlertDialogDescription>
   <div className="annual-overrides">
    <table aria-label="年休・計年が設定を超える職員">
     <thead><tr><th scope="col">職員名</th><th scope="col">設定</th><th scope="col">必要回数</th></tr></thead>
     <tbody>{annualOverrides.map(({name,target,required})=><tr key={name}>
      <th scope="row">{name}</th><td>{target}回</td><td><strong>{required}回</strong><span>（＋{required-target}回）</span></td>
     </tr>)}</tbody>
    </table>
   </div>
   <AlertDialogFooter>
    <AlertDialogCancel onClick={()=>{setGuideIndex(null);if(!editing){setTab('settings');setSetting('staff')}}}>{editing?'キャンセル':'設定に戻る'}</AlertDialogCancel>
    <AlertDialogAction disabled={busy} onClick={()=>{if(annualExtras)generate(undefined,annualExtras,pendingSeconds.current)}}>{annualExtras?.some(n=>n>0)?'希望休を優先して作成':'手入力を優先して作成'}</AlertDialogAction>
   </AlertDialogFooter>
  </AlertDialogContent>
 </AlertDialog>
 <AlertDialog open={initialCleanup.length>0} onOpenChange={open=>{if(!open)finishCleanup(false)}}>
  <AlertDialogContent className="delete-confirmation annual-confirmation">
   <AlertDialogTitle>休暇集計を3年度分に整理しますか？</AlertDialogTitle>
   <AlertDialogDescription>古い記録が必要な場合は、整理する前に全班のJSONを保存してください。</AlertDialogDescription>
   {initialCleanup.map((line,i)=><p key={i}>{line}</p>)}
   <button type="button" className="button secondary" onClick={exportBackup}>整理前のJSONを保存</button>
   <AlertDialogFooter>
    <AlertDialogCancel>後で</AlertDialogCancel>
    <AlertDialogAction onClick={()=>finishCleanup(true)}>3年度分に整理</AlertDialogAction>
   </AlertDialogFooter>
  </AlertDialogContent>
 </AlertDialog>
 <AlertDialog open={!!pendingBackup} onOpenChange={open=>{if(!open&&!restoring)setPendingBackup(null)}}>
  <AlertDialogContent className="delete-confirmation annual-confirmation">
   <AlertDialogTitle>全班のバックアップを復元しますか？</AlertDialogTitle>
   <AlertDialogDescription>「{pendingBackup?.name}」でこの端末の全班データを置き換えます。</AlertDialogDescription>
   {pendingBackup&&<RestoreComparison current={hydrated?workspace:undefined} next={pendingBackup.workspace} legacy={pendingBackup.legacy}/>}
   {pendingBackup?.cleanup.map((line,i)=><p role="alert" key={i}>{line}</p>)}
   {restoreError&&<p role="alert" className="backup-error">{restoreError}</p>}
   <AlertDialogFooter>
    <AlertDialogCancel disabled={restoring}>キャンセル</AlertDialogCancel>
    <AlertDialogAction disabled={busy||restoring||(!hydrated&&!loadError)}
     onClick={event=>{event.preventDefault();void confirmRestore()}}>{restoring?'保存中…':'復元する'}</AlertDialogAction>
   </AlertDialogFooter>
  </AlertDialogContent>
 </AlertDialog>
 <AlertDialog open={!!pendingDeletion} onOpenChange={open=>{if(!open)setPendingDeletion(null)}}>
  <AlertDialogContent className="delete-confirmation" onCloseAutoFocus={e=>{
   if(deleteTrigger.current?.isConnected){e.preventDefault();deleteTrigger.current.focus({preventScroll:true})}
  }}>
   <AlertDialogTitle>「{pendingDeletion?.name}」を削除しますか？</AlertDialogTitle>
   <AlertDialogDescription>{pendingDuty
    ? pendingDutyLocks.length
     ? <>この担務は固定済みの勤務表で使われています。{pendingDutyLocks.map(iso).join('、')} の固定を解除すると削除できます。</>
     : <>この班の曜日別配置・担当可否・優先度から削除します。固定指定{pendingDuty.hope}件を自動に戻し、欠区指定{pendingDuty.reductions}行から対象担務を取り除きます。勤務表は再作成が必要です。設定を変更するまでは「削除を元に戻す」で戻せます。</>
    : pendingDeletion?.kind==='staff'
     ? <>この職員と対応する希望入力を削除します。{pendingStaffExtras>0&&`この職員を指名した増員設定${pendingStaffExtras}件も削除します。`}勤務表は再作成が必要です。</>
     : <>選択した1件を削除します。勤務表は再作成が必要です。</>}
   </AlertDialogDescription>
   <AlertDialogFooter>
    <AlertDialogCancel>キャンセル</AlertDialogCancel>
    <AlertDialogAction variant="destructive" disabled={pendingDutyLocks.length>0} onClick={confirmDeletion}>削除する</AlertDialogAction>
   </AlertDialogFooter>
  </AlertDialogContent>
 </AlertDialog>
 {notice&&<div className="toast" role="status"><Check size={18}/>{flexibleRestDisplay(notice)}<button aria-label="通知を閉じる" onClick={()=>setNotice('')}><X size={15}/></button></div>}
 {inputTarget&&<Dialog open onOpenChange={open=>{if(!open)setInputTarget(null)}}>
  <DialogContent className="unified-input-dialog" showCloseButton={false}>
   <DialogTitle className="sr-only">{inputTarget.person===undefined?'日ごとの配置チェック・増員設定':'職員の入力'}</DialogTitle>
   <DialogDescription className="sr-only">{iso(inputTarget.day)}の設定</DialogDescription>
   <button type="button" className="modal-close icon-btn" aria-label="閉じる" onClick={()=>setInputTarget(null)}><X size={20}/></button>
   {guideIndex===hopeGuideIndex&&tab==='hope'&&<InputDialogGuide key={inputTarget.day+':'+inputTarget.person}/>}
   {inputTarget.person===undefined?<DayStaffingDialog key={inputTarget.day} cfg={cfg} day={inputTarget.day} disabled={inputsDisabled}
    onSave={(values,index)=>{
     if(inputsDisabled)return;
     const {day}=inputTarget;
     edit(n=>{
      if(n.rosterLocks?.[day]?.length)return;
      const before=index===undefined?undefined:n.extraRaw[index];
      const row={...values,row:before?.row??nextStaffingRow(n.extraRaw),num:day};
      if(index===undefined)n.extraRaw.push(row);
      else if(before?.num===day)n.extraRaw[index]=row;
     });
     setNotice('増員の設定を保存しました。');
    }}
    onRemove={(index,button)=>{requestDeletion('extraRaw',index,button);setInputTarget(null)}}
    onStaff={person=>setInputTarget({...inputTarget,person})}/>
    :<StaffInputDialog key={inputTarget.day+':'+inputTarget.person} cfg={cfg} day={inputTarget.day} person={inputTarget.person} roster={roster} verifiedRoster={verifiedRoster} disabled={inputsDisabled}
     onHope={(value,index)=>{
      if(inputsDisabled)return;
      const {day,person}=inputTarget;
      if(person===undefined)return;
      edit(n=>{
       if(n.rosterLocks?.[day]?.length)return;
       setHopeValue(n,person,day-n.startNum,value);
       if(index!==undefined&&n.extraRaw[index]?.num===day)n.extraRaw.splice(index,1);
      });
      setInputTarget(null);
      if(guideRunning&&guideIndex===hopeGuideIndex&&fieldIndex===1)nextHopeStep();
     }}
     onRest={(kind,duty,restSourceNum,index)=>{
      if(inputsDisabled)return;
      const {day,person}=inputTarget;
      if(person===undefined)return;
      edit(n=>{
       if(n.rosterLocks?.[day]?.length)return;
       const name=n.staff[person].name;
       const before=index===undefined?undefined:n.extraRaw[index];
       const assignment=duty==='補助'
        ? {supportSlot:before?.supportSlot??nextSupportSlot(n.extraRaw,day)}
        : {dutyIndex:duty};
       const row:StaffingEntry={row:before?.row??nextStaffingRow(n.extraRaw),num:day,count:1,name,mode:'extra',kind,...assignment,restSourceNum,fromStaffCell:true};
       setHopeValue(n,person,day-n.startNum,'');
       if(index===undefined)n.extraRaw.push(row);
       else n.extraRaw[index]=row;
      });
      setInputTarget(null);
      if(guideRunning&&guideIndex===hopeGuideIndex&&fieldIndex===1)nextHopeStep();
     }}
     onRemove={(index,button)=>{requestDeletion('extraRaw',index,button);setInputTarget(null)}}
     onDay={()=>setInputTarget({day:inputTarget.day})}/>}
  </DialogContent>
 </Dialog>}
 {help&&<div className="modal-backdrop" onClick={()=>setHelp(false)}><section className="modal help-modal" role="dialog" aria-modal="true" aria-label="使い方ナビ" onClick={e=>e.stopPropagation()}><button className="modal-close icon-btn" aria-label="閉じる" onClick={()=>setHelp(false)}><X size={20}/></button><h2>使い方ナビ</h2><p>{active.name}　·　{storageIssue?'進捗はこの画面を閉じるまで保持します。':'進捗はこの端末に班ごとに保存します。パスした手順は未確認に含みます。'}</p>
 <div className="journey-start">
  <button className="button primary" onClick={()=>openGuideStep(0)}>最初から始める</button>
  <button className="button secondary" onClick={()=>openGuideStep(journey.step,journey.field,journey.only)}>続きから始める<small>{guideSteps[journey.step].title} · {journey.field+1}番目</small></button>
  <button className="button secondary" onClick={startHere}>この画面から始める</button>
  <button className="button secondary" disabled={firstPending<0} onClick={()=>openGuideStep(firstPending,0,true)}>{firstPending<0?'未確認なし':'未確認だけ案内'}</button>
 </div>
 {currentStep<0&&<p>バックアップは「JSONを保存」で全班のデータを保存できます。下から案内する項目を選んでください。</p>}
 <SetupPath menu steps={guideSteps} current={guideRunning?guideIndex:null} journey={journey} skip={skipNext} go={i=>openGuideStep(i)} stop={endGuide}/>
 <div className="journey-tools">{guideRunning&&<button className="button secondary" onClick={endGuide}>ナビを終了</button>}<button className="journey-stop" onClick={resetGuide}>進捗だけリセット</button></div>
 <details><summary>詳しい使い方</summary><div className="info-box"><ShieldCheck size={18}/><span>端末内保存：職員・希望休・勤務表はIndexedDBに保存します。勤務データの送信・自動同期はありません。</span></div><ol><li><b>配置設定を確認</b><p>画面上部で班を選びます。すべての設定・希望休・勤務表は班ごとに保存されます。「職員別設定」で、職員ごとに休日パターンを「指定なし」「二連休」「単休」から選べます。作成期間と曜日別の配置担務を設定し、祝日を登録します。</p><p>「配置設定 → 基本設定」の「廃休買上回数」は、本務者・非常勤別に、作成期間全体を通じて職員1人に配置できる上限を設定します。空欄はおまかせです。増員指定がなくても通常勤務で足りない分だけ補い、同じ回数で成立する場合は廃休を買上より優先します。0回にした種類は使いません。</p><p>職員指定・固定済みの分を含めて集計します。種類別の回数を均等にし、同条件なら合計回数が少ない職員を優先します。</p></li><li><b>希望休を入力</b><p>希望する休みや固定勤務を選択します。</p><div className="info-box"><Leaf size={18}/><span>「{FLEX_REST_LABEL}」は日付を指定して休みの種類を自動で決めます。平日は同じ週の振替休を優先し、必要に応じて設定日数内で年休・計年を使います。<br/>「非番・週休」を平日に指定すると、その週の土曜・日曜への振替出勤が必要です。日曜日には非番を配置しません。日曜日以外の祝日に「非番」を指定した週は、その日だけを非番とします。印刷・PDFは上段「祝休」、下段「非番」で表示します。年休は土日祝に指定できません。冬休・夏休は月曜〜金曜（祝日を含む）に指定できます。年休の回数には含みません。特休は指定した日にだけ配置します。非番を特休に変更した場合は計年・年休を非番へ、週休を特休に変更した場合は同じ週の非番を週休へ、計年・年休を非番へ振り替えます。振替には同じ週を優先し、手入力した年休・計年は指定日に残します。</span></div></li><li><b>3案を自動作成して比較</b><p>条件を満たした案を表示します。不成立の場合も、新しい確認用勤務表と不足・条件違反を表示します。異なる案が3件に満たない場合もあります。CSV出力・印刷で活用できます。</p></li></ol><div className="info-box">翌日の配慮は努力目標です。適用職員について、元の担務の翌日に、選んだ担務または休みを優先します。担当可否・必要担務・固定指定を優先します。</div><p className="fine muted">自動保存はこのブラウザのみ。設定の「保存・バックアップ」からJSONを保存すると、別の端末へ移せます。</p></details></section></div>}
 </div>{validStart&&validDays&&roster&&!stale&&<div className={outputPreview?'output-preview':'output-hidden'}>{outputPreview&&<div className="output-controls"><b>{isReview?'未成立・確認用勤務表':'担務指定表'}・印刷プレビュー（A4横・1枚）</b><span>用紙に合わせて自動調整済み。保存は印刷画面で「PDFに保存」を選択</span><button className="button primary" onClick={()=>window.print()}>印刷・PDF保存</button><button className="button secondary" onClick={()=>setOutputPreview(false)}>閉じる</button></div>}<RosterPrint cfg={cfg} roster={roster} team={active.name} option={recordOption}/></div>}</>
}
