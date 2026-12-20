import type {ReactNode} from 'react';

export default function GuideExplanation({children,detail}:{children:ReactNode;detail:string}){
 return <div className="guide-reading">
  {children}
  {detail&&<details className="guide-explanation"><summary>詳しく見る</summary><p>{detail}</p></details>}
 </div>;
}
