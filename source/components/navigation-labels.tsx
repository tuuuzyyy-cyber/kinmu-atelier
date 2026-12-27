'use client';
export const guideSteps=[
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
export function NavText({label}:{label:string}){
 const [first,last]=navLabels[label];
 return <span className="bottom-menu-text"><span>{first}</span>{label==='希望休・指定勤'&&<i>・</i>}<span>{last}</span></span>;
}
export const hopeGuideIndex=guideSteps.findIndex(step=>step.tab==='hope');
