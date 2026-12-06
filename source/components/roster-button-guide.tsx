'use client';
import {useGuidePopup} from './use-guide-popup';

import {useEffect} from 'react';

const steps=[
 ['generate','3案を自動作成','今の設定で勤務表を最大3案作ります。作成中は「中止」で探索を止められます。'],
 ['options','案を選ぶ','作成すると、ここに「案1」などが並びます。番号を押すと、その案の勤務表に切り替わります。'],
 ['period','期間を変更','基本設定を開いて、勤務表の開始日と終了日を変更します。'],
 ['scope','表示期間','「全期間」または見たい週を選ぶと、表に表示する日付を切り替えられます。'],
 ['week','週の固定','最新の検証済み勤務表でチェックすると、その週の配置を次の作成にも引き継ぎます。外すと固定を解除できます。'],
 ['day','日の固定','日付のチェックを入れると、その日だけ配置を固定できます。週の一部だけ残したいときに使います。'],
 ['cell','職員の勤務マス','マスを押すと、その職員の希望休や固定勤を指定できます。保存した指定は、次の自動作成で反映されます。'],
 ['hope','希望を入力','希望休・固定勤の表を開きます。複数の日や職員の指定をまとめて確認できます。'],
 ['print','印刷・PDF出力','表示中の案の印刷プレビューを開きます。内容を確認して「印刷・PDF保存」を押してください。'],
 ['csv','CSV出力','表示中の案をCSVファイルに保存します。表計算アプリで開けます。'],
] as const;

export default function RosterButtonGuide({index,setIndex,onBack,onFinish,onList,weekLockReason}:{weekLockReason:string;index:number;setIndex:(n:number)=>void;onBack:()=>void;onFinish:(pass:boolean)=>void;onList:()=>void}){
 const [id,title,hint]=steps[index];
 const {popupRef,popupClass,positionPopup,inDock}=useGuidePopup();
 useEffect(()=>{
  const target=document.querySelector<HTMLElement>(`[data-roster-guide="${id}"]`);
  if(!target)return;
  target.classList.add('guide-field-active');
  target.setAttribute('aria-describedby','roster-button-hint');
  target.scrollIntoView({block:'center',inline:'center',behavior:'instant'});
  positionPopup(target);
  return ()=>{target.classList.remove('guide-field-active');target.removeAttribute('aria-describedby')};
 },[id,positionPopup]);
 return inDock(<aside ref={popupRef} className={popupClass} aria-label="勤務表のボタン案内">
  <div aria-live="polite"><strong>{index+1} / {steps.length}　{title}</strong><p id="roster-button-hint">{id==='week'&&weekLockReason?weekLockReason:hint}</p></div>
  <div className="guide-actions">
   <button className="button secondary" onClick={()=>index?setIndex(index-1):onBack()}>戻る</button>
   <button className="button primary" onClick={()=>index===steps.length-1?onFinish(false):setIndex(index+1)}>{index===steps.length-1?'ナビを終了':'次へ'}</button>
   <button className="button secondary" onClick={()=>onFinish(true)}>パスして終了</button>
   <button className="button secondary" onClick={onList}>手順一覧</button>
  </div>
 </aside>)
}
