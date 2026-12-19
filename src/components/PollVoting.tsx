import type {ReactNode} from 'react';
import {useEffect,useId,useRef,useState} from 'react';
import {Link} from 'react-router';
import {useAuth} from '../lib/auth';
import type {NewsArticle,PollSummary} from '../lib/news';
import {newsLanguage} from '../lib/news-language';
import PollResults from './PollResults';
import {frontendRecord,readFrontendResponse,responseArray,responseField,responseFlag,responseNumber,responseStrings,responseText} from '../lib/frontend-response';
interface Ballot {selection:Array<string>;revision:number;pollRevision:number;poll:PollSummary}
function ballotData(body:object):Ballot{
 const poll=frontendRecord(responseField(body,'poll')),mode=responseText(poll,'mode'),closed=responseFlag(poll,'closed'),locked=responseFlag(poll,'locked'),revision=responseNumber(body,'revision'),pollRevision=responseNumber(body,'pollRevision'),displayRevision=responseNumber(poll,'revision'),voters=responseNumber(poll,'voters');
 const selection=responseStrings(responseField(body,'selection'));
 const options=responseArray(responseField(poll,'options')).map(value=>{
  const option=frontendRecord(value),id=responseText(option,'id'),label=responseText(option,'label'),votes=responseNumber(option,'votes');
  if(id===undefined||label===undefined||votes===undefined){throw Error('Reload to check your vote');}
  return {id,label,votes};
 });
 if(revision===undefined||!Number.isSafeInteger(revision)||revision<0||pollRevision===undefined||!Number.isSafeInteger(pollRevision)||displayRevision===undefined||voters===undefined||closed===undefined||locked===undefined||(mode!=='single'&&mode!=='multiple')||new Set(selection).size!==selection.length||!selection.every(id=>options.some(option=>option.id===id))){throw Error('Reload to check your vote');}
 return {selection,revision,pollRevision,poll:{mode,closed,locked,revision:displayRevision,voters,options}};
}
export default function PollVoting({article,actions}:{article:NewsArticle;actions:ReactNode}){const auth=useAuth();if(!article.poll){return null;}if(auth.status==='loading'){return <><p role="status">Checking your session…</p><PollResults poll={article.poll} language={newsLanguage(article.language)}/><div className="poll-actions">{actions}</div></>;}if(auth.status==='error'){return <><p role="alert">Reload to check your session before voting.</p><PollResults poll={article.poll} language={newsLanguage(article.language)}/><div className="poll-actions">{actions}</div></>;}if(!auth.session){return <><p><Link to="/login">Log in</Link> to vote.</p><PollResults poll={article.poll} language={newsLanguage(article.language)}/><div className="poll-actions">{actions}</div></>;}if(!auth.session.emailVerified){return <><p>Verify your email before voting.</p><PollResults poll={article.poll} language={newsLanguage(article.language)}/><div className="poll-actions">{actions}</div></>;}return <BallotForm key={article.id+':'+auth.session.account.userId+':'+auth.session.csrfToken} article={article} initialPoll={article.poll} actions={actions} proof={auth.session.csrfToken}/>;}
function BallotForm({article,initialPoll,proof,actions}:{article:NewsArticle;initialPoll:PollSummary;proof:string;actions:ReactNode}){
 const [poll,setPoll]=useState(initialPoll),[ballot,setBallot]=useState<Ballot|null>(null),[selection,setSelection]=useState<Array<string>>([]),[pending,setPending]=useState(false),[checking,setChecking]=useState(true),[message,setMessage]=useState(''),[retry,setRetry]=useState(0),sending=useRef(false),alive=useRef(true),group=useId();
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 const endpoint='/api/polls/'+encodeURIComponent(article.id),headers={'X-LAN-Request':'1','X-LAN-Session-Proof':proof};
 useEffect(()=>{const c=new AbortController();void fetch(endpoint,{credentials:'same-origin',redirect:'error',headers:{'X-LAN-Request':'1','X-LAN-Session-Proof':proof},signal:AbortSignal.any([c.signal,AbortSignal.timeout(15_000)])}).then(async r=>{const body=await readFrontendResponse(r);if(!r.ok){throw Error(responseText(body,'error')??'Voting unavailable');}const b=ballotData(body);if(!c.signal.aborted){setBallot(b);setPoll(b.poll);setSelection(b.selection);}}).catch((error:unknown)=>{if(!c.signal.aborted){setMessage(error instanceof Error?error.message:'Voting unavailable');}}).finally(()=>{if(!c.signal.aborted){setChecking(false);}});return()=>c.abort();},[endpoint,proof,retry]);
 async function save(){if(!ballot||checking||sending.current){return;}sending.current=true;setPending(true);setMessage('');try{const r=await fetch(endpoint,{method:'POST',credentials:'same-origin',redirect:'error',headers:{...headers,'Content-Type':'application/json','X-CSRF-Token':proof},body:JSON.stringify({selection,revision:ballot.revision,pollRevision:ballot.pollRevision}),signal:AbortSignal.timeout(15_000)});const body=await readFrontendResponse(r);if(!r.ok){throw Error(responseText(body,'error')??'Vote could not be confirmed. Refresh results before retrying');}const b=ballotData(body);if(alive.current){setBallot(b);setSelection(b.selection);setPoll(b.poll);setMessage('Your vote is saved.');}}catch(error){if(alive.current){setMessage(error instanceof Error?error.message:'Vote could not be confirmed. Refresh results');}}finally{sending.current=false;if(alive.current){setPending(false);}}}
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
    <button type="submit" className="button" disabled={!selection.length||!!unchanged}>{pending?'Saving…':ballot?.revision?'Save changes':'Vote'}</button>
   </fieldset>
  </form>}
  <p className="poll-vote-status" role="status">{checking?'Checking your saved vote…':message}</p>
  <PollResults poll={poll} language={newsLanguage(article.language)}/>
  <div className="poll-actions">
   <button type="button" className="button button-secondary" disabled={pending||checking} onClick={()=>{setChecking(true);setMessage('');setRetry(n=>n+1);}}>Refresh results</button>
   {actions}
  </div>
 </section>;
}
