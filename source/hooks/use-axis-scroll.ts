'use client';
import {useEffect,useRef} from 'react';

/** Keep each one-finger drag or wheel gesture on its first dominant axis. */
export function useAxisScroll(enabled:boolean){
 const ref=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  const el=ref.current;
  if(!enabled||!el)return;
  let axis:'x'|'y'|null=null,touchId:number|null=null;
  let startX=0,startY=0,last=0,lastTime=0,velocity=0,frame=0;
  let dragged=false,suppressClickUntil=0,wheelAxis:'x'|'y'|null=null,wheelTime=0;
  const stop=()=>{cancelAnimationFrame(frame);frame=0;};
  const moveBy=(amount:number,direction:'x'|'y')=>{
   if(direction==='y'&&el.scrollHeight<=el.clientHeight&&!el.closest('.table-expanded')){
    const before=window.scrollY;window.scrollBy(0,amount);return window.scrollY!==before;
   }
   const before=direction==='x'?el.scrollLeft:el.scrollTop;
   if(direction==='x')el.scrollLeft+=amount;else el.scrollTop+=amount;
   return (direction==='x'?el.scrollLeft:el.scrollTop)!==before;
  };
  const start=(e:TouchEvent)=>{
   stop();axis=null;touchId=null;dragged=false;velocity=0;
   if(e.touches.length!==1)return;
   const t=e.touches[0];touchId=t.identifier;startX=t.clientX;startY=t.clientY;
   lastTime=performance.now();
  };
  const move=(e:TouchEvent)=>{
   // Leave multi-finger gestures to browser zoom.
   if(e.touches.length!==1){touchId=null;axis=null;return;}
   const t=Array.from(e.touches).find(t=>t.identifier===touchId);
   if(!t||!e.cancelable)return;
   e.preventDefault();
   if(!axis){
    const dx=t.clientX-startX,dy=t.clientY-startY;
    if(Math.max(Math.abs(dx),Math.abs(dy))<3)return;
    axis=Math.abs(dx)>Math.abs(dy)?'x':'y';
    last=axis==='x'?startX:startY;
   }
   dragged=true;
   const position=axis==='x'?t.clientX:t.clientY,now=performance.now();
   const delta=last-position;
   velocity=delta/Math.max(8,now-lastTime);
   moveBy(delta,axis);last=position;lastTime=now;
  };
  const end=(e:TouchEvent)=>{
   if(e.touches.length){touchId=null;axis=null;return;}
   if(dragged)suppressClickUntil=performance.now()+350;
   const direction=axis;touchId=null;axis=null;
   if(!direction||!dragged||e.type==='touchcancel'||performance.now()-lastTime>80)return;
   let previous=performance.now();
   const coast=(now:number)=>{
    const dt=Math.min(32,now-previous);previous=now;
    velocity*=Math.exp(-dt/180);
    if(Math.abs(velocity)<0.02||!moveBy(velocity*dt,direction)){frame=0;return;}
    frame=requestAnimationFrame(coast);
   };
   frame=requestAnimationFrame(coast);
  };
  const wheel=(e:WheelEvent)=>{
   if(e.ctrlKey)return;
   const now=performance.now();
   if(now-wheelTime>180)wheelAxis=null;
   wheelTime=now;
   const dx=e.shiftKey&&!e.deltaX?e.deltaY:e.deltaX,dy=e.shiftKey?0:e.deltaY;
   if(!dx&&!dy)return;
   wheelAxis??=Math.abs(dx)>Math.abs(dy)?'x':'y';
   // A vertical-only table still permits normal page scrolling.
   const overflow=wheelAxis==='x'?el.scrollWidth>el.clientWidth:el.scrollHeight>el.clientHeight;
   if(!overflow&&wheelAxis==='y'&&!dx)return;
   e.preventDefault();stop();
   const scale=e.deltaMode===1?16:e.deltaMode===2?(wheelAxis==='x'?el.clientWidth:el.clientHeight):1;
   moveBy((wheelAxis==='x'?dx:dy)*scale,wheelAxis);
  };
  const click=(e:MouseEvent)=>{
   if(e.detail&&performance.now()<suppressClickUntil){e.preventDefault();e.stopPropagation();}
  };
  el.addEventListener('touchstart',start,{passive:true});
  el.addEventListener('touchmove',move,{passive:false});
  el.addEventListener('touchend',end);el.addEventListener('touchcancel',end);
  el.addEventListener('wheel',wheel,{passive:false});el.addEventListener('click',click,true);
  return()=>{
   stop();el.removeEventListener('touchstart',start);el.removeEventListener('touchmove',move);
   el.removeEventListener('touchend',end);el.removeEventListener('touchcancel',end);
   el.removeEventListener('wheel',wheel);el.removeEventListener('click',click,true);
  };
 },[enabled]);
 return ref;
}
