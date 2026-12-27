import type {Workspace} from '../lib/use-team-workspace';

function totals(workspace:Workspace){
 let records=0,plans=0;
 for(const {annual} of workspace.teams){
  records+=annual.records.length;
  for(const year of Object.values(annual.plans)){
   for(const plan of Object.values(year))plans+=Object.keys(plan).length;
  }
 }
 return [workspace.teams.length,records,plans];
}

export default function RestoreComparison({current,next,legacy}:{
 current?:Workspace;next:Workspace;legacy:string[];
}){
 const before=current&&totals(current);
 const after=totals(next);
 return <div className="restore-comparison">
  <table aria-label="復元前後の全班合計">
   <thead><tr><th>全班合計</th><th>復元前</th><th>復元後</th></tr></thead>
   <tbody>{['班数','勤務表履歴','予定日数の設定'].map((label,i)=>
    <tr key={label}><th scope="row">{label}</th><td>{before?.[i]??'不明'}</td>
     <td className={before&&after[i]<before[i]?'restore-warning':''}>{after[i]}</td></tr>)}</tbody>
  </table>
  <small>予定日数は職員・年度・休暇別に、0日も含めて1件と数えます。</small>
  {legacy.length>0&&<p role="alert" className="restore-warning">年度記録のない旧形式の班があります（{legacy.join('、')}）。この班の履歴と予定日数は空になります。</p>}
  {before?.some((n,i)=>n>after[i])&&<p role="alert" className="restore-warning">赤字の項目は件数が減ります。復元するデータを確認してください。</p>}
  <p>{current?'復元直前の全班データをこの端末に1世代保存します。次の復元で更新されます。':'現在のデータを読み取れません。復元前に「保存データを退避」をご利用ください。'}</p>
 </div>;
}
