'use client';
import GuideExplanation from './guide-explanation';
import {useGuidePopup} from './use-guide-popup';

import {useEffect} from 'react';

const steps=[
 ['generate','3案を自動作成','今の設定で勤務表を最大3案作ります。作成中は「中止」で探索を止められます。','「おまかせ」は週休・非番で足りない分を年休にします。手入力と合わせて設定回数を超える場合は、職員別の必要回数を確認してから作成できます。作成後は各案に切り替えて配置を確認できます。'],
 ['options','案を選ぶ','作成すると、ここに「案1」などが並びます。番号で案を切り替え、採用する案を選んだら「記録する」で休暇集計に残せます。','同じ日付・同じ職員のマスを見比べると、案ごとの配置の違いが分かります。'],
 ['record','記録する','選んだ案を休暇集計に保存し、職員ごとの休暇取得日数を自動集計します。','検証済みの最新の案が対象です。同じ期間は確認後に上書きできます。'],
 ['period','期間を変更','基本設定を開いて、勤務表の開始日と終了日を変更します。','変更した期間で配置を確認するには、基本設定を確認して勤務表を再作成します。'],
 ['week','週の固定','最新の検証済み勤務表でチェックすると、その週の配置を次の作成にも引き継ぎます。外すと固定を解除できます。','例：第1週の配置が決まっている場合、その週を固定してから再作成します。変更できる日のみで調整するため、固定が多いと成立しにくくなります。'],
 ['day','日の固定','日付のチェックを入れると、その日だけ配置を固定できます。週の一部だけ残したいときに使います。','例：水曜日だけ確定している場合は、その日付を固定します。同じ週のほかの日は調整できます。'],
 ['cell','職員の勤務マス','マスから希望休や固定勤を指定できます。応援要員は「希望休・指定勤」から担務を指定します。保存した指定は、次の自動作成で反映されます。','例：ある職員の火曜日を休みにしたいときは、その人の火曜日のマスを開き、休みの種類を選んで保存します。'],
 ['hope','希望を入力','希望休・指定勤の表を開きます。複数の日や職員の指定をまとめて確認できます。','個人の指定は職員のマス、その日の増員は日付ボタンから入力できます。'],
 ['print','印刷・PDF出力','表示中の案の印刷プレビューを開きます。内容を確認して「印刷・PDF保存」を押してください。','出力する案を選び、プレビューで対象の職員と日付を確認してから印刷します。'],
 ['csv','CSV出力','表示中の案をCSVファイルに保存します。表計算アプリで開けます。','複数案がある場合は、保存したい案に切り替えてから出力します。'],
] as const;

export default function RosterButtonGuide({index,setIndex,onBack,onFinish,onList,recordReason,weekLockReason}:{recordReason:string;weekLockReason:string;index:number;setIndex:(n:number)=>void;onBack:()=>void;onFinish:(pass:boolean)=>void;onList:()=>void}){
 const [id,title,hint,detail]=steps[index];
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
  <GuideExplanation key={id} detail={detail}><div aria-live="polite"><strong>{index+1} / {steps.length}　{title}</strong><p id="roster-button-hint">{id==='week'&&weekLockReason?weekLockReason:id==='record'&&recordReason?recordReason:hint}</p></div></GuideExplanation>
  <div className="guide-actions">
   <button className="button secondary" onClick={()=>index?setIndex(index-1):onBack()}>戻る</button>
   <button className="button primary" onClick={()=>index===steps.length-1?onFinish(false):setIndex(index+1)}>{index===steps.length-1?'休暇集計へ':'次へ'}</button>
   <button className="button secondary" onClick={()=>onFinish(true)}>パス</button>
   <button className="button secondary" onClick={onList}>手順一覧</button>
  </div>
 </aside>)
}
