import { isHtmlElement } from '../lib/dom-elements';
import {useEffect,useRef,useState} from 'react';
import type {NewsArticle} from '../lib/news';
export default function NewsShare({article,onClose}:{article:NewsArticle;onClose:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),[message,setMessage]=useState(article.title+'\n'+(article.excerpt?article.excerpt+'\n':'')+new URL('/news/'+article.slug,location.origin).href),[status,setStatus]=useState('');
 useEffect(()=>{const previous=document.activeElement;dialog.current?.showModal();return()=>{if(isHtmlElement(previous)&&previous.isConnected){previous.focus({preventScroll:true});}};},[]);
 async function copyAnnouncement(){try{await navigator.clipboard.writeText(message);setStatus('Copied. Paste into your Discord channel when ready.');}catch{setStatus('Select the message above and copy it manually.');}}
 return <dialog ref={dialog} className="role-wizard news-share-dialog" aria-labelledby="news-share-heading" onCancel={onClose}><h2 id="news-share-heading">Share announcement</h2><label className="news-field">Prepared message<textarea autoFocus rows={6} maxLength={2000} value={message} onChange={e=>setMessage(e.target.value)}/></label><p>You choose the conversation or channel and press Send yourself.</p><p role="status">{status}</p><div className="news-actions"><a className="button button-secondary" href={'https://wa.me/?text='+encodeURIComponent(message)} target="_blank" rel="noreferrer">Share to WhatsApp ↗</a><button type="submit" className="button button-secondary" onClick={()=>void copyAnnouncement()}>Copy for Discord</button><button type="submit" className="button button-secondary" onClick={onClose}>Close</button></div></dialog>;
}
