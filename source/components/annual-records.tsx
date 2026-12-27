'use client';
import {useState} from 'react';
import AnnualGuide,{type AnnualNavigation} from './annual-guide';
import TableViewport from './table-viewport';
import {ChevronLeft,ChevronRight,BookOpen,Trash2} from 'lucide-react';
import {AlertDialog,AlertDialogContent,AlertDialogTitle,AlertDialogDescription,AlertDialogFooter,AlertDialogCancel,AlertDialogAction} from './ui/alert-dialog';
import type defaults from '../lib/defaults';
import {retention,retainThreeYears,annualRows,categories,conflict,fiscalYear,maxima,progress,samePeriod,saveEntry,type Archive,type Category,type Entry,type Plan} from '../lib/annual';
import {isoDay} from '../lib/roster-dates';

const period=(cfg:typeof defaults)=>isoDay(cfg.startNum)+' 〜 '+isoDay(cfg.endNum);
type Prompt={title:string;message:string;action:string;apply:()=>void};
function Confirm({prompt,close}:{prompt:Prompt;close:()=>void}){
 return <AlertDialog open onOpenChange={v=>{if(!v)close()}}>
  <AlertDialogContent className="delete-confirmation annual-confirmation">
   <AlertDialogTitle>{prompt.title}</AlertDialogTitle>
   <AlertDialogDescription style={{whiteSpace:'pre-line'}}>{prompt.message}</AlertDialogDescription>
   <AlertDialogFooter>
    {prompt.action!=='閉じる'&&<AlertDialogCancel>キャンセル</AlertDialogCancel>}
    <AlertDialogAction onClick={prompt.apply}>{prompt.action}</AlertDialogAction>
   </AlertDialogFooter>
  </AlertDialogContent>
 </AlertDialog>;
}

export function RecordButton({entry,team,archive,onSave,editing}:{entry?:Entry;team:string;archive:Archive;onSave:(next:Archive)=>void;editing:boolean}){
 const [confirm,setConfirm]=useState(false);
 const previous=entry&&conflict(archive.records,entry.cfg);
 const blocked=entry&&previous&&!samePeriod(previous.cfg,entry.cfg);
 const range=entry&&retention(archive,fiscalYear(entry.cfg.endNum));
 const tooOld=range&&entry&&entry.cfg.startNum<range.start;
 const action=previous?'上書きする':'記録する';
 return <>
  <button data-roster-guide="record" type="button" className="button primary" disabled={!entry}
   title={entry?'選択中の案を全期間記録':'最新の検証済み勤務表が必要です'} onClick={()=>setConfirm(true)}>
   <BookOpen size={15}/>{editing?'上書き保存':'記録する'}
  </button>
  {confirm&&entry&&<Confirm close={()=>setConfirm(false)} prompt={tooOld?
   {title:'保存期間の範囲外です',message:range.first+'年4月1日以降に始まる勤務表を選んでください。',action:'閉じる',apply:()=>{}}:blocked?
   {title:'記録済みの期間と重なっています',message:period(previous.cfg)+' の記録があります。二重集計を防ぐため、期間を確認してください。',action:'閉じる',apply:()=>{}}:
   {title:previous?'同じ期間の記録を上書きしますか？':'勤務表を記録しますか？',
    message:team+'　案'+(entry.option+1)+'\n'+period(entry.cfg)+'（全期間）\n'+
     (fiscalYear(entry.cfg.startNum)!==fiscalYear(entry.cfg.endNum)?'4月1日を境に年度を分けて集計します。':'')+
     (previous?'以前の記録を置き換え、取得日数を再集計します。':'')+(range?.message?'\n'+range.message:''),
    action,apply:()=>onSave(saveEntry(archive,entry))}}/>}
 </>;
}

function PlanSelect({name,kind,value,change}:{name:string;kind:Category;value?:number;change:(n?:number)=>void}){
 return <select aria-label={name+' '+kind+'の予定日数'} value={value??''} onChange={e=>change(e.target.value===''?undefined:Number(e.target.value))}>
  <option value="">－</option>
  {Array.from({length:maxima[kind]+1},(_,n)=><option key={n} value={n}>{n}</option>)}
 </select>;
}

export const sections=['年間集計','勤務表履歴','年度設定'] as const;
export function AnnualRecords({archive,staff,year,section,setYear,onChange,onOpen,team,navigation}:{
 navigation?:AnnualNavigation;
 archive:Archive;staff:typeof defaults.staff;year:number;section:string;setYear:(n:number)=>void;
 onChange:(a:Archive)=>void;onOpen:(entry:Entry)=>void;team:string
}){
 const [partial,setPartial]=useState<Entry>();
 const range=retention(archive);
 const tooOld=range&&year<range.first;
 const [bulk,setBulk]=useState<Plan>({});
 const [prompt,setPrompt]=useState<Prompt>();
 const [detail,setDetail]=useState<{name:string;kind:Category;dates:number[]}>();
 const rows=annualRows(archive,year,staff);
 const plans=archive.plans[year]??{};
 const records=archive.records.filter(({cfg})=>fiscalYear(cfg.startNum)<=year&&fiscalYear(cfg.endNum)>=year);
 const copyable=staff.filter(p=>Object.keys(archive.plans[year-1]?.[p.annualId!]??{}).length);
 function save(next:Record<string,Plan>,confirmed=false){
  const updated={...archive,plans:{...archive.plans,[year]:next}};
  const message=retention(updated)?.message;
  const commit=()=>onChange(retainThreeYears(updated));
  if(message&&!confirmed)setPrompt({title:'保存期間を更新しますか？',message,action:'整理して保存',apply:commit});
  else commit();
 }
 function planRow(name:string,plan:Plan,update:(plan:Plan)=>void){
  return categories.map(kind=><td key={kind}><PlanSelect name={name} kind={kind} value={plan[kind]} change={value=>{
   const next={...plan};
   if(value===undefined)delete next[kind];else next[kind]=value;
   update(next);
  }}/></td>);
 }
 function apply(copy:boolean){
  const targets=copy?copyable:staff;
  const cleanup=retention(archive,year)?.message;
  setPrompt({title:copy?'前年度の予定日数をコピーしますか？':'全職員に適用しますか？',
   message:year+'年度　'+team+'・'+targets.length+'人\n'+(copy?'同じ職員の前年度の設定済み項目を上書きします。':categories.filter(k=>bulk[k]!=null).map(k=>k+' '+bulk[k]+'日').join('、'))+'\n空欄の項目は現在の設定を維持します。'+(cleanup?'\n'+cleanup:''),
   action:copy?'コピーする':'適用する',apply:()=>{
    const next={...plans};
    for(const person of targets){
     const id=person.annualId!;
     next[id]={...plans[id],...(copy?archive.plans[year-1][id]:bulk)};
    }
    save(next,true);setBulk({});
   }});
 }
 return <section className="settings-card annual-panel">
  {navigation&&<AnnualGuide navigation={navigation} empty={!records.length} hasStaff={!!staff.length}
   canApply={!!Object.keys(bulk).length} canCopy={!!copyable.length}/>}
  <div className="annual-title">
   <div className="annual-year"><button aria-label="前年度" onClick={()=>setYear(year-1)}><ChevronLeft size={18}/></button>
    <strong>{year}年度</strong>
    <button aria-label="次年度" onClick={()=>setYear(year+1)}><ChevronRight size={18}/></button></div>
   <span>{year}/4/1 〜 {year+1}/3/31</span>
   <span>{team} · 記録 {records.length}件</span>
  </div>
  <p>保存期間は班ごとに最新の3年度分です。{range&&'保存対象は'+range.first+'〜'+range.latest+'年度です。'}</p>
  {range?.message&&<button className="button secondary" onClick={()=>setPrompt({
   title:'古い年度を整理しますか？',message:range.message+'必要な場合は先に全班のJSONを保存してください。',
   action:'3年度分に整理',apply:()=>{onChange(retainThreeYears(archive));setYear(range.latest)}
  })}>3年度分に整理</button>}
  <h2>{section}</h2>
  {section==='年間集計'&&<>
   <p>取得日数／予定日数（推進率）　数字を押すと取得日を確認できます。</p>
   {!records.length&&<p>この年度の記録はありません。勤務表で案を選び「記録する」を押してください。</p>}
   <TableViewport title={section} className="annual-scroll"><table className="annual-summary" aria-label="休暇の年間集計">
    <thead><tr><th>職員名</th>{categories.map(k=><th key={k}>{k}</th>)}</tr></thead>
    <tbody>{rows.map(({id,name,removed,dates})=><tr key={id}><th scope="row">{name}{removed&&<small>（過去の職員）</small>}</th>
     {categories.map(kind=>{
      const goal=plans[id]?.[kind],count=dates[kind].length;
      const rate=progress(count,goal);
      return <td key={kind}><button className="annual-count" aria-label={name+' '+kind+' '+count+'日／'+(goal??'未設定')+'（'+rate.text+'）'} onClick={()=>setDetail({name,kind,dates:dates[kind]})}>
       <b>{count}／{goal??'－'}</b><span data-rate={rate.tone}>（{rate.text}）</span>
      </button></td>;
     })}</tr>)}</tbody>
   </table></TableViewport>
   <p>予定が未設定または0日の場合、推進率は「－」です。本務者の年休は計年に集計します。</p>
  </>}
  {section==='年度設定'&&tooOld&&<p>保存期間より前の年度には予定日数を設定できません。</p>}
  {section==='年度設定'&&!tooOld&&<>
   <p>年間の予定日数を選択すると保存されます。年休・計年・特休は0〜40日、夏休・冬休は0〜10日。－は未設定です。</p>
   <TableViewport title={section} className="annual-scroll"><table aria-label="休暇の予定日数">
    <thead><tr><th>職員名</th>{categories.map(k=><th key={k}>{k}</th>)}</tr></thead>
    <tbody><tr className="annual-bulk"><th scope="row">一括設定</th>{planRow('一括設定',bulk,setBulk)}</tr>
     {staff.map(person=>{
      const id=person.annualId!;
      return <tr key={id}><th scope="row">{person.name}</th>{planRow(person.name,plans[id]??{},v=>save({...plans,[id]:v}))}</tr>;
     })}
    </tbody>
   </table></TableViewport>
   <div className="annual-actions">
    <button className="button primary" data-annual-action="apply" disabled={!Object.keys(bulk).length} onClick={()=>apply(false)}>全職員に適用</button>
    <button className="button secondary" data-annual-action="copy" disabled={!copyable.length} onClick={()=>apply(true)}>前年度からコピー</button>
   </div>
   <p>予定日数は年間集計専用です。自動生成の年休回数は「配置設定」の「職員別設定」で設定します。</p>
  </>}
  {section==='勤務表履歴'&&<>
   {!records.length&&<p className="annual-empty">この年度の記録はありません。</p>}
   {records.map((entry,index)=><div className="annual-history" key={entry.cfg.startNum}>
    <div><b>第{index+1}回　{period(entry.cfg)}</b><p>案{entry.option+1} · {entry.cfg.staff.length}人{fiscalYear(entry.cfg.startNum)!==fiscalYear(entry.cfg.endNum)&&' · 年度またぎ'}</p></div>
    <button className="button secondary" onClick={()=>entry.partial?setPartial(entry):onOpen(entry)}>{entry.partial?'閲覧のみ':'開く'}</button>
    <button className="annual-delete" aria-label={period(entry.cfg)+'の記録を削除'} onClick={()=>setPrompt({title:'勤務表の記録を削除しますか？',message:team+'　'+period(entry.cfg)+'\nこの勤務表の全期間を削除し、関係する年度を再集計します。',action:'削除する',apply:()=>onChange({...archive,records:archive.records.filter(r=>r!==entry)})})}><Trash2 size={17}/>削除</button>
   </div>)}
   {!!records.some(r=>!r.partial)&&<p>「開く」から閲覧、印刷・PDF出力、修正・再作成ができます。</p>}
  </>}
  {partial&&<AlertDialog open onOpenChange={v=>{if(!v)setPartial(undefined)}}>
   <AlertDialogContent className="delete-confirmation annual-confirmation">
    <AlertDialogTitle>{period(partial.cfg)}</AlertDialogTitle>
    <AlertDialogDescription>保存期間内の勤務だけを表示しています。</AlertDialogDescription>
    <div className="annual-overrides"><table>
     <thead><tr><th>職員名</th>{partial.roster.values[0].map((_,i)=><th key={i}>{i+1}日</th>)}</tr></thead>
     <tbody>{partial.cfg.staff.map((person,p)=><tr key={person.annualId}><th>{person.name}</th>
      {partial.roster.values[p].map((value,i)=><td key={i}>{value}</td>)}</tr>)}</tbody>
    </table></div>
    <AlertDialogFooter><AlertDialogCancel>閉じる</AlertDialogCancel></AlertDialogFooter>
   </AlertDialogContent>
  </AlertDialog>}
  {prompt&&<Confirm prompt={prompt} close={()=>setPrompt(undefined)}/>}
  {detail&&<AlertDialog open onOpenChange={v=>{if(!v)setDetail(undefined)}}><AlertDialogContent className="delete-confirmation annual-confirmation">
   <AlertDialogTitle>{detail.name}　{detail.kind} · {detail.dates.length}日</AlertDialogTitle>
   <AlertDialogDescription>{year}年度の取得日と記録した勤務表</AlertDialogDescription>
   <div className="annual-dates">{detail.dates.length?detail.dates.map(day=>{
    const entry=records.find(r=>r.cfg.startNum<=day&&r.cfg.endNum>=day)!;
    return <p key={day}><b>{isoDay(day)}</b>　{period(entry.cfg)}</p>;
   }):'取得記録はありません。'}</div>
   <AlertDialogFooter><AlertDialogCancel>閉じる</AlertDialogCancel></AlertDialogFooter>
  </AlertDialogContent></AlertDialog>}
 </section>;
}
