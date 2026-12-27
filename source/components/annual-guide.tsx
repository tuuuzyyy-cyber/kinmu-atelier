'use client';
import {useLayoutEffect} from 'react';
import GuideExplanation from './guide-explanation';
import {useGuidePopup} from './use-guide-popup';

export const annualSteps = [
 {section:'年度設定', target:'.annual-year', title:'年度切替',
  hint:'左右の矢印で、確認する年度を選びます。',
  detail:'1年度は4月1日から翌年3月31日までです。勤務表や予定日数を保存した最新年度を含む3年度分を班ごとに保存します。年度をまたぐ勤務表は、取得日ごとに年度を分けて集計します。'},
 {section:'年度設定', title:'年度設定',
  hint:'職員ごとに、年度内に取得する予定の日数を設定します。',
  detail:'ここでの設定は推進率の計算に使います。自動生成の年休回数は「配置設定」の「職員別設定」で設定します。'},
 {section:'年度設定', target:'tbody tr:not(.annual-bulk) select', title:'予定日数',
  hint:'職員の欄を押して選ぶと保存されます。年休・計年・特休は0〜40日、夏休・冬休は0〜10日です。',
  detail:'「－」は未設定、0日は取得予定がない場合に選びます。どちらも推進率は「－」になります。'},
 {section:'年度設定', target:'[data-annual-action="apply"]', title:'全職員に適用',
  hint:'「一括設定」で選んだ日数を、確認後にこの班の全職員に適用します。',
  detail:'例として年休だけ20日を選ぶと、全職員の年休を20日に更新します。「－」の項目は各職員の設定を保ちます。'},
 {section:'年度設定', target:'[data-annual-action="copy"]', title:'前年度からコピー',
  hint:'同じ職員の前年度の予定日数を、確認後に今年度へコピーします。',
  detail:'前年度に日数が設定されている項目だけを上書きします。取得実績はコピーされません。'},
 {section:'年間集計', title:'年間集計',
  hint:'上段は取得日数／予定日数、下段は推進率です。',
  detail:'8／20（40%）なら、予定20日のうち8日を取得し、残りは12日です。推進率は取得日数÷予定日数×100で計算します。本務者の年休は計年に集計します。'},
 {section:'年間集計', target:'.annual-count', title:'集計表の数字',
  hint:'数字を押すと、休暇を取得した日と記録元の勤務表を確認できます。',
  detail:'職員名と休暇の種類が交わるマスを押します。取得日が表示されたら、確認後に閉じてナビを続けてください。'},
 {section:'勤務表履歴', title:'勤務表履歴',
  hint:'選択した年度に記録した勤務表を、期間と案番号で確認できます。',
  detail:'勤務表で採用する案を選び「記録する」を押すと、全期間が履歴に追加されます。同じ期間を上書きすると集計も更新されます。'},
 {section:'勤務表履歴', target:'.annual-history .button', title:'開く',
  hint:'記録した勤務表を開いて、閲覧・印刷・修正ができます。',
  detail:'「開く」を押すとナビを終了し、履歴の勤務表に移ります。修正後は「上書き保存」で取得日数も再集計されます。'},
 {section:'勤務表履歴', target:'.annual-delete', title:'削除',
  hint:'対象の期間を確認して削除すると、休暇の取得日数が再集計されます。',
  detail:'年度をまたぐ勤務表も全期間が削除され、両年度の集計が変わります。操作を試さずに「ナビを終了」で案内を終えられます。'}
] as const;

export type AnnualNavigation = {
 index:number;
 go:(index:number)=>void;
 finish:(pass:boolean)=>void;
 list:()=>void;
};

export default function AnnualGuide({navigation,empty,hasStaff,canApply,canCopy}:{
 navigation:AnnualNavigation;empty:boolean;hasStaff:boolean;canApply:boolean;canCopy:boolean;
}){
 const {go,finish,list}=navigation;
 const count=empty?annualSteps.findIndex(step=>step.title==='開く'):annualSteps.length;
 const index=Math.min(navigation.index,count-1);
 const step=annualSteps[index];
 const {popupRef,popupClass,positionPopup,inDock}=useGuidePopup();
 const noHistory=empty&&step.section==='勤務表履歴';
 const last=index===count-1;
 let hint:string=step.hint;
 let selector:string='target' in step?step.target:'.annual-menu [aria-current="page"]';
 if(noHistory){
  selector='.annual-empty';
  hint='この年度の履歴は空です。勤務表で案を選び「記録する」を押すと、ここに「開く」と「削除」が表示されます。';
 }else if(step.title==='予定日数'&&!hasStaff){
  selector='.annual-bulk';
  hint='先に「職員別設定」で職員を登録してください。';
 }else if(step.title==='全職員に適用'&&!canApply){
  hint='先に表の「一括設定」で日数を選んでください。選んだ項目だけを、この班の全職員に適用できます。';
 }else if(step.title==='前年度からコピー'&&!canCopy){
  hint='この班の職員に前年度の予定日数が設定されていないため、コピーできません。';
 }else if(empty&&step.section==='年間集計'){
  hint+=' 勤務表で案を選び「記録する」を押すと取得日数が反映されます。';
 }
 useLayoutEffect(()=>{
  const target=document.querySelector<HTMLElement>(selector)??document.querySelector<HTMLElement>('.annual-panel h2');
  if(!target)return;
  target.classList.add('guide-field-active');
  target.setAttribute('aria-describedby','annual-guide-hint');
  if(target.closest('.annual-menu')){
   positionPopup(null);
   document.querySelector('.annual-panel')?.scrollIntoView({block:'start',behavior:'instant'});
  }else{
   target.scrollIntoView({block:'center',inline:'center',behavior:'instant'});
   positionPopup(target);
  }
  return ()=>{
   target.classList.remove('guide-field-active');
   target.removeAttribute('aria-describedby');
  };
 },[selector,positionPopup]);
 return inDock(<aside ref={popupRef} className={popupClass} aria-label="休暇集計のボタン案内">
  <GuideExplanation key={index} detail={step.detail}>
   <div aria-live="polite"><strong>{index+1} / {count}　{step.title}</strong><p id="annual-guide-hint">{hint}</p></div>
  </GuideExplanation>
  <div className="guide-actions">
   <button className="button secondary" onClick={()=>go(index-1)}>戻る</button>
   <button className="button primary" onClick={()=>last?finish(false):go(index+1)}>{last?'ナビを終了':'次へ'}</button>
   <button className="button secondary" onClick={()=>finish(true)}>パス</button>
   <button className="button secondary" onClick={list}>手順一覧</button>
  </div>
 </aside>);
}
