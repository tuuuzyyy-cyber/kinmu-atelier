import {useLayoutEffect,useState,type ReactNode} from 'react';
import {createPortal} from 'react-dom';

export function useGuidePopup(){
 const [popup,popupRef]=useState<HTMLElement|null>(null);
 const [dock,setDock]=useState<HTMLElement|null>(null);
 useLayoutEffect(()=>{setDock(document.getElementById('guide-dock'))},[]);
 const [target,positionPopup]=useState<HTMLElement|null>(null);
 useLayoutEffect(()=>{
  const shell=dock?.parentElement;
  const main=shell?.querySelector('main');
  if(!popup||!main||!shell)return;
  main.classList.add('guide-content');
  const menu=document.querySelector('.settings-menu')??document.querySelector('.bottom-bar');
  const viewport=window.visualViewport;
  function layout(){
   if(!popup||!main||!shell)return;
   const top=viewport?.offsetTop??0;
   const visibleBottom=top+(viewport?.height??window.innerHeight);
   const bottom=Math.min(visibleBottom,menu?.getBoundingClientRect().top??visibleBottom)-8;
   shell.style.setProperty('--guide-top',top+'px');
   shell.style.setProperty('--guide-bottom-edge',(window.innerHeight-bottom)+'px');
   shell.style.setProperty('--guide-room',Math.max(48,(bottom-top)*.45)+'px');
   shell.style.setProperty('--guide-content-bottom',(window.innerHeight-bottom+popup.offsetHeight+8)+'px');
   if(!target?.isConnected)return;
   const area=main.getBoundingClientRect(),box=target.getBoundingClientRect();
   if(box.top<area.top+4||box.bottom>area.bottom-4){
    main.scrollBy({top:box.top-area.top-Math.max(4,(area.height-box.height)/2),behavior:'instant'});
   }
  }
  layout();
  const observer=new ResizeObserver(layout);
  observer.observe(popup);
  if(target)observer.observe(target);
  if(menu)observer.observe(menu);
  window.addEventListener('resize',layout);
  viewport?.addEventListener('resize',layout);
  viewport?.addEventListener('scroll',layout);
  return ()=>{
   observer.disconnect();
   window.removeEventListener('resize',layout);
   viewport?.removeEventListener('resize',layout);
   viewport?.removeEventListener('scroll',layout);
   main.classList.remove('guide-content');
   for(const key of ['--guide-top','--guide-bottom-edge','--guide-room','--guide-content-bottom'])shell.style.removeProperty(key);
  };
 },[target,popup,dock]);
 return {popupRef,popupClass:'guide-popup',positionPopup,inDock:(content:ReactNode)=>dock?createPortal(content,dock):null};
}
