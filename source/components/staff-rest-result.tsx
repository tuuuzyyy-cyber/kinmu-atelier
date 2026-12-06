import {isoDay} from '../lib/roster-dates';
import type {StaffRestUse} from '../lib/roster-types';

export default function StaffRestResult({result}:{result?:StaffRestUse}){
 return <div className="staff-rest-result">
  <span>勤務表で使った休み</span>
  {result?<strong>{isoDay(result.source).replaceAll('-','/')} {result.label}</strong>
   :<p>最新の自動生成結果があると、使った休みを表示します。</p>}
 </div>;
}
