import {optimize, searchLimitSeconds} from './solve.mjs';

self.onmessage=async ({data:{cfg,reference,confirmAnnual,approved}})=>{
 const deadline=performance.now()+1000*searchLimitSeconds(cfg);
 try {
  const {default:init}=await import('./highs-1.16.0.mjs');
  const highs=await init({locateFile:()=>new URL('./highs-1.16.0.wasm',import.meta.url).href});
  self.postMessage(optimize(cfg,highs,{deadline,reference,confirmAnnual,approved,checkpoint:rosters=>self.postMessage({type:'verified',rosters}),progress:message=>self.postMessage(message)}));
 }catch(error){
  self.postMessage({type:'error',failureKind:'runtimeError',message:'新方式の計算を実行できませんでした。'+String(error?.message??error)});
 }
};
