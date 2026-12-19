import { isDomNode } from '../lib/dom-elements';
import {useEffect,useId,useRef,useState} from 'react';
import '../CSS/PublicShare.css';

export function publicShareLinks(title:string,url:string){
 const text=title+'\n'+url;
 return [
  {label:'WhatsApp',href:'https://wa.me/?text='+encodeURIComponent(text)},
  {label:'Facebook',href:'https://www.facebook.com/sharer/sharer.php?u='+encodeURIComponent(url)},
  {label:'X',href:'https://twitter.com/intent/tweet?text='+encodeURIComponent(title)+'&url='+encodeURIComponent(url)},
  {label:'Bluesky',href:'https://bsky.app/intent/compose?text='+encodeURIComponent(text)},
  {label:'LinkedIn',href:'https://www.linkedin.com/sharing/share-offsite/?url='+encodeURIComponent(url)},
  {label:'E-mail',href:'mailto:?subject='+encodeURIComponent(title.replaceAll(/[\r\n]/g,' '))+'&body='+encodeURIComponent(text)},
 ];
}

export default function PublicShare({title,url,kind='article',compact=false}:{title:string;url:string;kind?:'article'|'event';compact?:boolean}){
 const root=useRef<HTMLDivElement>(null),button=useRef<HTMLButtonElement>(null),id=useId();
 const [open,setOpen]=useState(false),[status,setStatus]=useState(''),[fallback,setFallback]=useState(false);
 useEffect(()=>{
  if(!open){return;}
  const outside=(event:PointerEvent)=>{if(isDomNode(event.target)&&!root.current?.contains(event.target)){setOpen(false);}};
  const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'){setOpen(false);button.current?.focus({preventScroll:true});}};
  document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);
  return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);};
 },[open]);
 async function copyLink(){try{await navigator.clipboard.writeText(url);setStatus('Link copied.');setFallback(false);}catch{setStatus('Select and copy the link below.');setFallback(true);}}
 return <div className={compact?'public-share public-share--compact':'public-share'} ref={root} onBlur={event=>{if(isDomNode(event.relatedTarget)&&!event.currentTarget.contains(event.relatedTarget)){setOpen(false);}}}>
  <button type="submit" ref={button} className="button button-secondary" aria-expanded={open} aria-controls={id}
   aria-label={compact?'Share':undefined} title={compact?'Share':undefined} onClick={()=>setOpen(value=>!value)}>
   <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m9 10 6-4M9 14l6 4"/></svg>{!compact&&' Share'}
  </button>
  <div id={id} className="public-share-options" hidden={!open}>
   <nav aria-label={'Share this '+kind}><ul>{publicShareLinks(title,url).map(link=><li key={link.label}><a href={link.href} target={link.label==='E-mail'?undefined:'_blank'} rel="noopener noreferrer">{link.label}<span aria-hidden="true">↗</span></a></li>)}
   <li><button type="submit" onClick={()=>void copyLink()}>Copy link</button></li></ul></nav>
   <p className="public-share-status" role="status">{status}</p>
   {fallback&&<label className="public-share-fallback">{kind==='event'?'Event':'Article'} link<input readOnly value={url} onFocus={event=>event.currentTarget.select()}/></label>}
  </div>
 </div>;
}
