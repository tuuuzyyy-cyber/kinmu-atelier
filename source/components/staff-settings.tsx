'use client';
import {AlertDialog,AlertDialogAction,AlertDialogCancel,AlertDialogContent,AlertDialogDescription,AlertDialogFooter,AlertDialogTitle,AlertDialogTrigger} from './ui/alert-dialog';
import TableViewport from './table-viewport';
import {Plus,X} from 'lucide-react';
import StaffNameInput from './staff-name-input';
import {renameStaff} from '../lib/staff-names';
import type {SettingsProps,DeleteSetting} from '../lib/settings-types';
type Props=SettingsProps & {MAX_STAFF:number;annualWarnings:string[];canAddStaff:boolean;addStaff:()=>void;requestDeletion:DeleteSetting};
export default function StaffSettings({cfg,edit,active,inputsDisabled,MAX_STAFF,annualWarnings,canAddStaff,addStaff,requestDeletion}:Props){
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
 return (
 <section data-guide-settings className="settings-card">
    <div className="section-title">
    <details className="section-help"><summary>
    <h2>職員別設定（{cfg.staff.length} / {MAX_STAFF}人）</h2><span className="section-help-arrow" aria-hidden="true">▶︎</span></summary><p>年休・計年は手入力と表固定の分を含めて数えます。「おまかせ」は週休・非番で足りない分を年休にします。手入力と合わせて設定を超えるときは、固定の有無にかかわらず作成前に確認します。年休は個人設定を優先し、標準の場合は基本設定の回数を使います。増員後も設定回数まで年休を優先し、担務の交代も含めて余剰要員を年休へ回します。増員・固定指定の補助は保護します。担当可否は空欄＝不可、0＝可能、1〜3＝入りたい、−1〜−3＝避けたい。休日パターンは年休・計年を含む作成期間全体の希望です。二連休はちょうど2日続く休みを、単休は休みが続かない配置を優先します。単休の間隔は基本設定で調整できます。</p></details><AlertDialog>
  <AlertDialogTrigger asChild>
    <button type="button" className="button secondary" disabled={!canAddStaff}><Plus size={16}/>職員追加</button></AlertDialogTrigger>
  <AlertDialogContent className="delete-confirmation">
   <AlertDialogTitle>職員を追加しますか？</AlertDialogTitle>
   <AlertDialogDescription>「{active.name}」に職員を1人追加します。</AlertDialogDescription>
   <AlertDialogFooter>
    <AlertDialogCancel>キャンセル</AlertDialogCancel>
    <AlertDialogAction disabled={!canAddStaff} onClick={addStaff}>追加する</AlertDialogAction>
   </AlertDialogFooter>
  </AlertDialogContent>
 </AlertDialog></div>
    <p className="fine">応援要員は「希望休・指定勤」で指定した担務だけに入り、ほかの日は空欄です。全担務を指定でき、休暇や補助は入りません。<br/>年休・計年は手入力を含む目標回数です。固定すると合計が設定回数に届かない場合は未成立になります。手入力と「おまかせ」に必要な年休が設定を超える場合は、作成前に確認します。</p>{annualWarnings.map((message,i)=>
    <p key={i} role="status" className="info-box">{message}</p>)}<TableViewport title="職員別設定の一覧（氏名列・見出し行固定）" className="staff-config-scroll">
    <table className="config-table">
    <thead>
    <tr>
    <th scope="col">氏名</th>
    <th scope="col" className="staff-detail-column staff-group-column">班</th>
    <th scope="col" className="staff-detail-column">区分</th>
    <th scope="col" className="staff-detail-column">年休</th>
    <th scope="col" className="staff-detail-column">休日パターン</th>
    <th scope="col" className="staff-detail-column">翌日の配慮</th>
    <th scope="col" className="staff-detail-column">補助</th>{cfg.duty.map(d=>
    <th className="staff-duty-column" key={d}>{d}</th>)}<th>削除</th></tr></thead>
    <tbody>{cfg.staff.map((p,i)=>
    <tr key={i}>
    <td><StaffNameInput key={p.annualId??i} staff={cfg.staff} index={i} onSave={name=>setStaff(i,'name',name)}/></td>
    <td className="staff-detail-column staff-group-column">
    <input aria-label={`${p.name}の班`} value={active.name} readOnly title={active.name}/></td>
    <td className="staff-detail-column">
    <select aria-label={`${p.name}の区分`} value={p.kind} onChange={e=>setStaff(i,'kind',e.target.value)}>
    <option value="">指定なし</option>
    <option>本務者</option>
    <option>非常勤</option>
    <option>応援要員</option></select></td>
    <td className="staff-detail-column">
    <select disabled={p.kind==='応援要員'} className="annual-leave-select" aria-label={`${p.name}の年休`} data-guide-number="annual" data-numeric-guide value={p.leave} onChange={e=>{const count=Number(e.target.value);edit(n=>{n.staff[i].leave=count;if(count<0)delete n.staff[i].leaveFixed})}}>
    <option value={-1}>標準</option>{Array.from({length:21},(_,n)=>n).map(n=>
    <option value={n} key={n}>{n}</option>)}</select>
    <label className="annual-count-lock">
    <input disabled={p.kind==='応援要員'} type="checkbox"  aria-label={`${p.name}の年休回数を固定`} checked={p.kind!=='応援要員'&&p.leaveFixed===true} onChange={e=>{const fixed=e.currentTarget.checked;edit(n=>{const person=n.staff[i];if(fixed){if(person.leave<0)person.leave=n.nLeave;person.leaveFixed=true}else delete person.leaveFixed})}}/>回数固定</label></td>
    <td className="staff-detail-column">
    <select disabled={p.kind==='応援要員'} aria-label={`${p.name}の休日パターン`} value={p.pat} onChange={e=>setStaff(i,'pat',Number(e.target.value))}>
    <option value={0}>指定なし</option>
    <option value={1}>二連休</option>
    <option value={2}>単休</option></select></td>
    <td className="staff-detail-column">
    <select disabled={p.kind==='応援要員'} aria-label={`${p.name}の翌日の配慮`} value={p.nightAfter?'適用':'指定なし'} onChange={e=>setStaff(i,'nightAfter',e.target.value==='適用')}>
    <option>指定なし</option>
    <option>適用</option></select></td>
    <td className="staff-detail-column">
    <select disabled={p.kind==='応援要員'} aria-label={`${p.name}の補助優先度`} data-guide-number="support" data-numeric-guide value={p.hojo} onChange={e=>setStaff(i,'hojo',+e.target.value)}>{[-3,-2,-1,0,1,2,3].map(v=>
    <option key={v}>{v}</option>)}</select></td>{cfg.duty.map((d,j)=>
    <td className="staff-duty-column" key={j}>
    <select disabled={p.kind==='応援要員'} className={p.kind==='応援要員'||p.ok[j]?'can-do':'cannot-do'} aria-label={`${p.name}の${d}担当可否・優先度`} data-guide-number="duty" data-numeric-guide value={p.kind==='応援要員'?0:p.ok[j]?p.pri[j]:'no'} onChange={e=>edit(n=>{n.staff[i].ok[j]=e.target.value!=='no';n.staff[i].pri[j]=e.target.value==='no'?0:+e.target.value})}>
    <option value="no">—</option>{[-3,-2,-1,0,1,2,3].map(v=>
    <option key={v}>{v}</option>)}</select></td>)}<td>
    <button type="button" className="icon-btn" disabled={inputsDisabled||cfg.staff.length<=1} title={cfg.staff.length<=1?'職員は1人以上残してください。':undefined} aria-label={`${p.name}を削除`} onClick={e=>requestDeletion('staff',i,e.currentTarget)}><X size={15}/></button></td></tr>)}</tbody></table></TableViewport></section>
 );
}
