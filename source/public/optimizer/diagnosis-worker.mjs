import init from './highs-1.16.0.mjs';
import {diagnose} from './diagnose.mjs?v=2';

self.onmessage=async({data:{cfg,preferred}})=>{
 try{
  const highs=await init({locateFile:()=>new URL('./highs-1.16.0.wasm',import.meta.url).href});
  self.postMessage({type:'done',...diagnose(cfg,preferred,highs,m=>self.postMessage(m))});
 }catch{self.postMessage({type:'done',message:'診断を実行できませんでした。'});}
};
