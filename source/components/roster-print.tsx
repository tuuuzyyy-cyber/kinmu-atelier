import {dateFromDay as date} from '../lib/roster-dates';
import {dutiesForDay,SEASONAL_LEAVE,FLEX_REST,restLabelForDisplay,flexibleRestDisplay} from '../public/roster-rules.mjs';
import type {Roster} from '../lib/roster-types';
import {useLayoutEffect,useRef} from 'react';
import defaults from '../lib/defaults';
const off=(v:string)=>[FLEX_REST,...SEASONAL_LEAVE,'非番','週休','年休','計年','祝日休','特別休'].includes(v);
const leaveColumns=['非番','週休','年休','特別休'];
const fullDate=(n:number)=>{const d=date(n);return `${d.getUTCFullYear()}年${d.getUTCMonth()+1}月${d.getUTCDate()}日`};
export default function RosterPrint({cfg,roster,team,option}:{cfg:typeof defaults;roster:Roster;team:string;option:number}){
 const days=Array.from({length:cfg.endNum-cfg.startNum+1},(_,j)=>cfg.startNum+j);
 const dayPages=Array.from({length:Math.ceil(days.length/28)},(_,i)=>days.slice(i*28,i*28+28));
 const staffPages=[cfg.staff.map((p,index)=>({...p,index}))];
 const documentRef=useRef<HTMLDivElement>(null);
 useLayoutEffect(()=>{
  const sheets=documentRef.current?.querySelectorAll<HTMLElement>('.print-sheet');
  if(!sheets)return;
  function fit(){
   sheets?.forEach(sheet=>{
    const content=sheet.firstElementChild as HTMLElement;
    if(!content.offsetHeight)return;
    // Measure before scaling so a wrapped label reserves the same space for every person.
    content.style.transform='none';
    content.style.removeProperty('--person-line-height');
    const rows=content.querySelectorAll<HTMLTableRowElement>('.print-person tr');
    let height=0;
    rows.forEach(row=>{height=Math.max(height,row.getBoundingClientRect().height)});
    content.style.setProperty('--person-line-height',Math.ceil(height)+'px');
    const verticalScale=Math.min(1,(sheet.clientHeight-1)/content.offsetHeight);
    content.style.transform='scaleY('+verticalScale+')';
   });
  }
  const observer=new ResizeObserver(fit);
  sheets.forEach(sheet=>observer.observe(sheet.firstElementChild!));
  fit();
  window.addEventListener('beforeprint',fit);
  return ()=>{observer.disconnect();window.removeEventListener('beforeprint',fit)};
 });
 function missing(n:number){return dutiesForDay(cfg,n).cancelled.map(i=>cfg.duty[i])}
 function missingLines(areas:string[]){return areas.map(area=><span key={area} style={{display:'block'}}>{area}</span>)}
 function holidayNonban(p:number,j:number){return cfg.hol.includes(cfg.startNum+j)&&cfg.hope[p]?.[j]==='非番'&&roster.values[p]?.[j]==='非番'}
 function color(p:number,j:number){
  const label=roster.extraRestLabels?.[p+':'+j];
  if(label==='非番') return 'var(--extra-buy-bg)';
  if(label==='週休') return 'var(--extra-cancel-bg)';
  const k=roster.kinds?.[p]?.[j];
  if(k===6) return undefined;
  return k===5?'#00ff00':off(roster.values[p]?.[j])?'#d9d9d9':k===4?'#fce4d6':undefined;
 }
 return <div ref={documentRef} className="print-document">{dayPages.flatMap((page,di)=>staffPages.map((staff,si)=><section className="print-sheet" key={`${di}-${si}`}><div className="print-fit" style={{fontSize:staff.length>22?'6pt':staff.length>16?'7pt':'8pt'}}>
 <header className="print-heading"><h1>{roster.verified===false?'未成立・確認用勤務表':'担務指定表'}</h1><div className="print-stamps">{['承認者','確認者','担当者','作成者'].map(s=><div key={s}>{s}</div>)}</div></header>
 {roster.verified===false&&<p className="print-review-warning">未成立：不足担務・増員不足・振替休・連勤などの条件を要確認。赤枠のセルは条件違反があります。</p>}
 <div className="print-dates">{[['作成',cfg.createNum],['から',cfg.startNum],['まで',cfg.endNum]].map(([label,n])=><div key={label}><span>{label}</span><span>{fullDate(Number(n))}</span></div>)}</div>
 <table className="print-roster"><colgroup><col style={{width:'3.5%'}}/><col style={{width:'8%'}}/><col style={{width:'3.5%'}}/>{page.map(n=><col key={n} style={{width:`${69/page.length}%`}}/>)}{leaveColumns.map(n=><col key={n} style={{width:'4%'}}/>)}</colgroup><thead>
 <tr className="print-holidays"><td colSpan={3}/>{page.map(n=><td key={n}>{cfg.hol.includes(n)?'祝日':''}</td>)}<td colSpan={leaveColumns.length}/></tr>
 <tr><th rowSpan={2}>班</th><th rowSpan={2}>氏名</th><th>日</th>{page.map(n=><th key={n} className={cfg.hol.includes(n)||date(n).getUTCDay()===0?'print-red':date(n).getUTCDay()===6?'print-blue':''}>{date(n).getUTCDate()}</th>)}{leaveColumns.map(s=><th rowSpan={2} key={s}>{restLabelForDisplay(s)}数</th>)}</tr>
 <tr><th>曜日</th>{page.map(n=><th key={n} className={cfg.hol.includes(n)||date(n).getUTCDay()===0?'print-red':date(n).getUTCDay()===6?'print-blue':''}>{'日月火水木金土'[date(n).getUTCDay()]}</th>)}</tr></thead>
 {staff.map(p=><tbody className="print-person" key={p.index}><tr><td rowSpan={2}>{p.grp}</td><td rowSpan={2} className="print-name">{p.name}</td><td>指定</td>{page.map(n=>{const j=n-cfg.startNum,v=roster.values[p.index]?.[j]||'';return <td key={n} style={{backgroundColor:color(p.index,j),outline:roster.issueCells?.[p.index+':'+j]?'2px solid #c92a2a':undefined,outlineOffset:'-2px'}}>{holidayNonban(p.index,j)?'祝休':roster.extraRestLabels?.[p.index+':'+j]||(v==='年休'&&p.kind==='本務者'?'計年':restLabelForDisplay(v))}</td>})}{leaveColumns.map(v=><td rowSpan={2} key={v}>{page.filter(n=>v==='年休'?['年休','計年'].includes(roster.values[p.index]?.[n-cfg.startNum]):roster.values[p.index]?.[n-cfg.startNum]===v).length}</td>)}</tr><tr className="print-change"><td>変更</td>{page.map(n=>{const j=n-cfg.startNum;return <td key={n} style={{backgroundColor:color(p.index,j),outline:roster.issueCells?.[p.index+':'+j]?'2px solid #c92a2a':undefined,outlineOffset:'-2px'}}>{holidayNonban(p.index,j)?'非番':roster.extraRestLabels?.[p.index+':'+j]?roster.values[p.index][j]:''}</td>})}</tr></tbody>)}
 <tbody className="print-person"><tr><td rowSpan={2}>{staff[0]?.grp}</td><td rowSpan={2}/><td>指定</td>{page.map(n=><td key={n}/>)}{leaveColumns.map(n=><td rowSpan={2} key={n}/>)}</tr><tr className="print-change"><td>変更</td>{page.map(n=><td key={n}/>)}</tr></tbody>
 <tbody className="print-totals">
 {['欠区','担務数','要員数','休み人数',...(roster.verified===false?['未配置担務','増員 確保/必要']:[])].map(label=>
  <tr key={label}><th scope="row" colSpan={3}>{label}</th>
   {page.map(n=>{
    const j=n-cfg.startNum;
    const values=roster.values.map(row=>row[j]);
    let total;
    switch(label){
     case '欠区': total=missingLines(missing(n));break;
     case '担務数': total=values.filter(value=>cfg.duty.includes(value)).length;break;
     case '要員数': total=values.filter(value=>value&&!off(value)&&value!=='研修'&&value!=='出張').length;break;
     case '休み人数': total=values.filter(off).length;break;
     case '未配置担務':
      total=missingLines(dutiesForDay(cfg,n).required.map(i=>cfg.duty[i]).filter(duty=>!values.includes(duty)));break;
     case '増員 確保/必要': {
      const entry=roster.diagnostics?.extra.find(entry=>entry.num===n);
      total=entry?entry.assigned+'/'+entry.required:'—';
      break;
     }
    }
    return <td key={n}>{total}</td>;
   })}
   <td colSpan={leaveColumns.length}/>
  </tr>)}
 </tbody></table>
 {roster.verified===false&&<p className="print-review-warning">詳細：{(roster.issues||[]).slice(0,3).map(x=>flexibleRestDisplay(x.split('\n')[0])).join(' / ')}（全件は画面・CSVで確認）</p>}
 <div className="print-legend">水色：買上　ピンク：廃休　灰：年休（本務者は計年）・非番・週休・祝休・冬休・夏休　緑：希望休　薄橙：祝日出勤{page.some(n=>missing(n).length>0)&&<>　欠区：{page.map(n=>{const areas=missing(n);return areas.length>0&&<span key={n} style={{display:'inline-block',verticalAlign:'top',marginRight:'1em'}}>{date(n).getUTCMonth()+1}/{date(n).getUTCDate()}{missingLines(areas)}</span>})}</>}</div>
 <footer className="print-page-note">{team}・案{option+1}　{fullDate(page[0])}～{fullDate(page[page.length-1])}　{di*staffPages.length+si+1}/{dayPages.length*staffPages.length}　集計：このページの期間（全職員）</footer>
 </div></section>))}</div>
}
