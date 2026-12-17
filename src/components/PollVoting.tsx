import type {ReactNode} from 'react';
import {useEffect,useId,useRef,useState} from 'react';
import {Link} from 'react-router';
import {useAuth} from '../lib/auth';
import type {NewsArticle,PollSummary} from '../lib/news';
import {newsLanguage} from '../lib/news-language';
import PollResults from './PollResults';
interface Ballot {selection:Array<string>;revision:number;pollRevision:number;poll:PollSummary}
function valid(b:Ballot){return b&&Number.isSafeInteger(b.revision)&&b.revision>=0&&Number.isSafeInteger(b.pollRevision)&&Array.isArray(b.selection)&&new Set(b.selection).size===b.selection.length&&!!b.poll&&['single','multiple'].includes(b.poll.mode)&&Array.isArray(b.poll.options)&&b.selection.every(id=>b.poll.options.some(o=>o.id===id));}
export default function PollVoting({article,actions}:{article:NewsArticle;actions:ReactNode}){const auth=useAuth();if(!article.poll){return null;}if(auth.status==='loading'){return <><p role="status">Checking your session…</p><PollResults poll={article.poll} language={newsLanguage(article.language)}/><div className="poll-actions">{actions}</div></>;}if(auth.status==='error'){return <><p role="alert">Reload to check your session before voting.</p><PollResults poll={article.poll} language={newsLanguage(article.language)}/><div className="poll-actions">{actions}</div></>;}if(!auth.session){return <><p><Link to="/login">Log in</Link> to vote.</p><PollResults poll={article.poll} language={newsLanguage(article.language)}/><div className="poll-actions">{actions}</div></>;}if(!auth.session.emailVerified){return <><p>Verify your email before voting.</p><PollResults poll={article.poll} language={newsLanguage(article.language)}/><div className="poll-actions">{actions}</div></>;}return <BallotForm key={article.id+':'+auth.session.account.userId+':'+auth.session.csrfToken} article={article} actions={actions} proof={auth.session.csrfToken}/>;}
function BallotForm({article,proof,actions}:{article:NewsArticle;proof:string;actions:ReactNode}){
 const [poll,setPoll]=useState(article.poll!),[ballot,setBallot]=useState<Ballot|null>(null),[selection,setSelection]=useState<Array<string>>([]),[pending,setPending]=useState(false),[checking,setChecking]=useState(true),[message,setMessage]=useState(''),[retry,setRetry]=useState(0),sending=useRef(false),alive=useRef(true),group=useId();
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 const endpoint='/api/polls/'+encodeURIComponent(article.id),headers={'X-LAN-Request':'1','X-LAN-Session-Proof':proof};
 useEffect(()=>{const c=new AbortController();setChecking(true);setMessage('');void fetch(endpoint,{credentials:'same-origin',redirect:'error',headers:{'X-LAN-Request':'1','X-LAN-Session-Proof':proof},signal:AbortSignal.any([c.signal,AbortSignal.timeout(15_000)])}).then(async r=>{const b=await r.json();if(!r.ok){throw Error(b.error??'Voting unavailable');}if(!valid(b)){throw Error('Reload to check your vote');}if(!c.signal.aborted){setBallot(b);setPoll(b.poll);setSelection(b.selection);}}).catch((error:unknown)=>{if(!c.signal.aborted){setMessage(error instanceof Error?error.message:'Voting unavailable');}}).finally(()=>{if(!c.signal.aborted){setChecking(false);}});return()=>c.abort();},[endpoint,proof,retry]);
 async function save(){if(!ballot||checking||sending.current){return;}sending.current=true;setPending(true);setMessage('');try{const r=await fetch(endpoint,{method:'POST',credentials:'same-origin',redirect:'error',headers:{...headers,'Content-Type':'application/json','X-CSRF-Token':proof},body:JSON.stringify({selection,revision:ballot.revision,pollRevision:ballot.pollRevision}),signal:AbortSignal.timeout(15_000)}),b=await r.json();if(!r.ok){throw Error(b.error??'Vote could not be confirmed. Refresh results before retrying');}if(!valid(b)){throw Error('Refresh results to confirm your vote');}if(alive.current){setBallot(b);setSelection(b.selection);setPoll(b.poll);setMessage('Your vote is saved.');}}catch(error){if(alive.current){setMessage(error instanceof Error?error.message:'Vote could not be confirmed. Refresh results');}}finally{sending.current=false;if(alive.current){setPending(false);}}}
 const unchanged=ballot&&JSON.stringify([...selection].sort())===JSON.stringify([...ballot.selection].sort());
 return <section className="poll-voting" aria-busy={checking||pending}>
  <h2>Your vote</h2>
  {!poll.closed&&<form onSubmit={e=>{e.preventDefault();void save();}}>
   <fieldset disabled={pending||checking||!ballot}>
    <legend>{poll.mode==='multiple'?'Choose every option that suits you. One vote per option per person.':'Choose one answer.'}</legend>
    <div className="poll-choices">
     {poll.options.map(option=><label className="poll-choice" key={option.id}>
      <input type={poll.mode==='multiple'?'checkbox':'radio'} name={group} checked={selection.includes(option.id)}
       onChange={e=>setSelection(current=>poll.mode==='single'?[option.id]:e.target.checked?[...current,option.id]:current.filter(id=>id!==option.id))}/>
      <span lang={newsLanguage(article.language)}>{option.label}</span>
     </label>)}
    </div>
    <button className="button" disabled={!selection.length||!!unchanged}>{pending?'Saving…':ballot?.revision?'Save changes':'Vote'}</button>
   </fieldset>
  </form>}
  <p className="poll-vote-status" role="status">{checking?'Checking your saved vote…':message}</p>
  <PollResults poll={poll} language={newsLanguage(article.language)}/>
  <div className="poll-actions">
   <button type="button" className="button button-secondary" disabled={pending||checking} onClick={()=>{setChecking(true);setRetry(n=>n+1);}}>Refresh results</button>
   {actions}
  </div>
 </section>;
}
