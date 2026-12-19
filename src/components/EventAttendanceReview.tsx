import PaymentInfoButton from './PaymentInfoButton';
import {euro} from '../lib/currency';
import PaymentRequestHelp from './PaymentRequestHelp';
import {paymentRequestProviders} from '../lib/payment-request';
import AttendanceTimeline from './AttendanceTimeline';
import {useEffect,useId,useRef,useState} from 'react';
import {useAuth} from '../lib/auth';
import type {EventReviewData,ReviewPerson} from '../lib/event-review';
import {useAttendanceReview} from '../lib/use-attendance-review';
import {registrationDate} from '../lib/event-registration';
import RegistrationPersonCard from './RegistrationPersonCard';
import './EventAttendanceReview.css';

function RetryReview({error,onRetry}:{error:string;onRetry:()=>void}){
 return <><p role="alert">{error}</p><button type="button" className="button button-secondary" onClick={onRetry}>Check again</button></>;
}

function ReviewDialog({person,finance,pending,refreshing,refreshError,conflict,message,onSave,onCancel,onRetry,availableDays}:{person:ReviewPerson;availableDays:Array<string>;finance:boolean;pending:boolean;refreshing:boolean;refreshError:string;conflict:boolean;message:string;onSave:(body:object)=>void;onCancel:()=>void;onRetry:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),[days,setDays]=useState([...person.days]),[reason,setReason]=useState('');
 useEffect(()=>{dialog.current?.showModal();},[]);
 const blocked=pending||refreshing||!!refreshError||conflict;
 return <dialog ref={dialog} className="role-wizard attendance-review-dialog" aria-labelledby="review-dialog-title" onCancel={e=>{if(pending){e.preventDefault();}}} onClose={onCancel}>
  <div className="wizard-heading"><h2 id="review-dialog-title">{finance?(person.complimentary?'Set to Pay':'Make complimentary'):'Review attendance'} · {person.name}</h2><button type="button" className="text-action" aria-label="Close review" disabled={pending} onClick={onCancel}>✕</button></div>
  <form onSubmit={e=>{e.preventDefault();if(!blocked){onSave({action:finance?'complimentary':'attendance',registrationId:person.registrationId,personId:person.id,...finance?{complimentary:!person.complimentary}:{days},reason});}}}><fieldset disabled={pending}>
   {finance?<p>{person.complimentary?'This person will pay for their retained days.':'This person will pay €0. Their retained days still count toward the shared daily rate.'}</p>:<><p>Choose the days to include in this person’s final bill, including any corrected days. Original registration history stays preserved. Guests are reviewed separately.</p><div className="registration-days">{availableDays.map(day=><label key={day}><input type="checkbox" checked={days.includes(day)} onChange={()=>setDays(current=>current.includes(day)?current.filter(d=>d!==day):availableDays.filter(d=>d===day||current.includes(d)))}/>{registrationDate(day)}</label>)}</div><button type="button" className="button button-secondary" onClick={()=>setDays([])}>Remove participant from attendance</button>{!days.length&&<p>No days retained. This person will be excluded from the final attendance divisor.</p>}</>}
   <label className="review-reason">Reason<input required minLength={3} maxLength={300} value={reason} onChange={e=>setReason(e.target.value)}/></label>{message&&<p role="alert">{message}</p>}
   {refreshing&&<p role="status">Updating attendance review before saving…</p>}
   {refreshError&&<RetryReview error={refreshError} onRetry={onRetry}/>}
   {conflict&&<p role="alert">This participant or the available days changed. Reopen the review to use the latest attendance.</p>}
   <div className="wizard-actions"><button type="button" className="button button-secondary" onClick={onCancel}>Cancel</button><button type="submit" className="button" disabled={blocked}>{pending?'Saving…':finance?'Save Pay/Free':'Save attendance'}</button></div>
  </fieldset></form>
 </dialog>;
}
function PaymentInstructions({id,data,pending,blocked,message,onSave,onDirty,onSent}:{id:string;data:EventReviewData;pending:boolean;blocked:boolean;message:string;onSent:()=>void;onSave:(body:object)=>Promise<boolean>;onDirty?:(dirty:boolean)=>void}){
 const paymentLinkId=useId();
 const latest={url:data.settings?.payment_url??'',instructions:data.settings?.instructions??''};
 const [seen,setSeen]=useState(latest),[base,setBase]=useState(latest);
 const [url,setUrl]=useState(latest.url),[instructions,setInstructions]=useState(latest.instructions),[reason,setReason]=useState('');
 const changed=url!==base.url||instructions!==base.instructions;
 const conflict=changed&&(base.url!==latest.url||base.instructions!==latest.instructions);
 function resetDraft(){
  setBase(latest);setUrl(latest.url);setInstructions(latest.instructions);setReason('');
 }
 if(seen.url!==latest.url||seen.instructions!==latest.instructions){
  setSeen(latest);
  if(!changed||(url===latest.url&&instructions===latest.instructions)){resetDraft();}
 }
 async function save(){
  if(pending||blocked||data.finalized||conflict||!changed){return;}
  if(await onSave({action:'instructions',paymentUrl:url,instructions,reason})){
   setBase({url,instructions});setReason('');
  }
 }
 useEffect(()=>{onDirty?.(changed);},[changed,onDirty]);
 return <details open={!!onDirty||undefined} className="review-payment-settings"><summary>Payment instructions (optional)</summary><p>Leave both fields empty to arrange payment entirely outside the website. Anything saved here appears on members’ final bills.</p><form onSubmit={e=>{e.preventDefault();void save();}}><fieldset disabled={pending||blocked||data.finalized}><div className="payment-request-label context-help-heading"><label htmlFor={paymentLinkId}>Payment request URL (optional)</label><PaymentRequestHelp/></div><input id={paymentLinkId} type="url" maxLength={2048} placeholder="https://betaalverzoek.rabobank.nl/betaalverzoek/?id=…" value={url} onChange={e=>setUrl(e.target.value)}/><p className="payment-request-help">Supported: {paymentRequestProviders}. Paste the full shared link.</p><label>Bank transfer / payment instructions (optional)<textarea maxLength={2000} rows={4} value={instructions} onChange={e=>setInstructions(e.target.value)} placeholder="Recipient, IBAN and payment reference"/></label>{changed&&<label>Reason for update<input required minLength={3} maxLength={300} value={reason} onChange={e=>setReason(e.target.value)}/></label>}</fieldset>
 {conflict&&<><p role="alert">The saved payment instructions changed while you were editing.</p><button type="button" className="button button-secondary" onClick={resetDraft}>Discard draft and load saved instructions</button></>}
 <div className="payment-instruction-actions"><button type="submit" className="button" disabled={pending||blocked||data.finalized||conflict||!changed}>{pending?'Saving…':'Save payment instructions'}</button>{data.finalized&&data.skipPaymentEmails?<p role="status">Payment emails were skipped for this event.</p>:data.finalized&&<PaymentInfoButton id={id} disabled={pending||blocked||changed} onSent={onSent}/>}</div><p role="status">{message}</p></form></details>;
}
export interface ReviewStepState {ready:boolean;busy:boolean;dirty:boolean}
interface AttendanceReviewProps {
 id:string;
 onChange:()=>void;
 initial?:EventReviewData;
 revision?:number|null;
 load?:(signal:AbortSignal,force?:boolean)=>Promise<EventReviewData>;
 onInvalidate?:()=>void;
 view?:'all'|'attendance'|'instructions';
 onStateChange?:(state:ReviewStepState)=>void;
}

export default function EventAttendanceReview(props:AttendanceReviewProps){
 const {status,session,administration}=useAuth();
 const proof=status==='ready'&&administration?.status==='ready'?session?.csrfToken:undefined;
 const owner=JSON.stringify([props.id,proof,session?.account.userId,administration?.authorization,administration?.sections]);
 return <AttendanceReviewForm key={owner} {...props} proof={proof} authorizationRevision={administration?.revision}/>;
}

function AttendanceReviewForm({id,view='all',onStateChange,...requests}:AttendanceReviewProps&{proof?:string;authorizationRevision?:number}){
 const {data,refreshing,refreshError,saving,message,clearMessage,save,retry,refreshAfterPayment}=useAttendanceReview({id,...requests});
 const reviewTrigger=useRef<HTMLButtonElement|null>(null);
 const [day,setDay]=useState<string|null>(null),[edit,setEdit]=useState<{person:ReviewPerson;finance:boolean;availableDays:Array<string>}|null>(null);
 const [dirty,setDirty]=useState(false);
 const pending=saving||refreshing;
 const canReview=!!data&&!data.finalized;
 const edited=canReview&&edit&&(!edit.finance||data.canFinance)?edit:null;
 if(edit&&!edited){setEdit(null);}
 if(dirty&&(!canReview||!data.canFinance)){setDirty(false);}
 const formDirty=dirty&&canReview&&data.canFinance;
 useEffect(()=>{onStateChange?.({ready:canReview&&!refreshError,busy:pending||!!edited,dirty:formDirty});},[canReview,refreshError,pending,edited,formDirty,onStateChange]);
 useEffect(()=>{if(!edit&&!pending&&reviewTrigger.current){reviewTrigger.current.focus({preventScroll:true});reviewTrigger.current=null;}},[edit,pending]);
 if(!data){return <section><h3>Attendance review</h3>{refreshError?<RetryReview error={refreshError} onRetry={retry}/>:<p role="status">Loading attendance review…</p>}</section>;}
 const activeDay=day&&data.days.includes(day)?day:null;
 const personDays=data.people.reduce((n,p)=>n+p.days.length,0),people=data.people.filter(p=>!activeDay||p.confirmed.includes(activeDay)||p.days.includes(activeDay));
 const currentPerson=edited&&data.people.find(person=>person.registrationId===edited.person.registrationId&&person.id===edited.person.id);
 const conflict=!!edited&&(!currentPerson||(edited.finance?currentPerson.complimentary!==edited.person.complimentary:
  JSON.stringify([currentPerson.days,data.days])!==JSON.stringify([edited.person.days,edited.availableDays])));
 function open(person:ReviewPerson,finance:boolean,trigger:HTMLButtonElement){
  reviewTrigger.current=trigger;clearMessage();setEdit({person,finance,availableDays:data?.days??[]});
 }
 async function saveCorrection(body:object){if(await save(body)){setEdit(null);}}
 return <section className="event-attendance-review" aria-busy={refreshing}>{refreshing&&<p className="event-panel-refresh" role="status">Updating attendance review…</p>}{view!=='instructions'&&<h3>Attendance review</h3>}{view!=='instructions'&&<p>Review the days to include in the final bills and correct Free attendance. Finish event closes registration and locks the bills.</p>}
  {view!=='instructions'&&<div className="review-totals"><span><strong>{data.people.filter(p=>p.days.length).length}</strong> retained participants</span><span><strong>{personDays}</strong> participant-days</span><span>Venue rental <strong>{euro(data.rentalCents)}</strong></span></div>}
  {data.finalized&&<p className="review-note">Event permanently finalized. Attendance, Pay/Free and payment instructions are locked.</p>}
  {!edited&&refreshError&&<RetryReview error={refreshError} onRetry={retry}/>}
  {view!=='attendance'&&(data.canFinance?<PaymentInstructions id={id} onSent={refreshAfterPayment} data={data} pending={saving} blocked={refreshing||!!refreshError} message={view==='instructions'?message:''} onSave={save} onDirty={onStateChange?setDirty:undefined}/>:<p>Payment instructions are prepared by staff with Planner and Finance permissions. You can finalize using the saved instructions.</p>)}
  {view!=='instructions'&&<>
  <nav className="registration-crew-filters" aria-label="Review attendance day"><button type="submit" className="button button-secondary" aria-pressed={!activeDay} onClick={()=>setDay(null)}>All days</button>{data.days.map(date=><button type="submit" key={date} className="button button-secondary" aria-pressed={activeDay===date} onClick={()=>setDay(date)}>{registrationDate(date)} · {data.people.filter(p=>p.days.includes(date)).length}</button>)}</nav><p role="status">{message}</p>
  <div className="registration-member-grid">{people.map(person=><RegistrationPersonCard key={person.registrationId+person.id} name={person.name} kind={person.kind}>
   <AttendanceTimeline days={data.days} places={person.days.map(day=>({day,status:'confirmed' as const}))} confirmedLabel="Attended"/>{!person.days.length&&<p>Removed from attendance</p>}{!person.confirmed.length&&!person.days.length&&<p>No confirmed days · waitlisted only</p>}
   <div className="review-person-actions"><button type="submit" className="button button-secondary" disabled={pending||!!refreshError||!canReview} onClick={event=>open(person,false,event.currentTarget)}>Review days</button>{data.canFinance&&<button type="button" className="review-pay-switch" role="switch" aria-checked={person.complimentary??false} aria-label={'Free attendance for '+person.name} disabled={pending||!!refreshError||!canReview} onClick={event=>open(person,true,event.currentTarget)}><span aria-hidden="true"/>Free attendance</button>}</div>
  </RegistrationPersonCard>)}</div>
  <details className="review-history"><summary>Review history</summary>{(data.deletedAccounts>0||data.anonymousPeople>0)&&<article className="review-note"><h4>{data.deletedAccounts?(data.deletedAccounts===1?'Account no longer exists':data.deletedAccounts+' accounts no longer exist'):'Former participants'}</h4><p>{data.anonymousPeople} anonymous historical participants · {data.anonymousDays.reduce((n,d)=>n+d.total,0)} retained participant-days</p><ul>{data.anonymousDays.filter(d=>d.total>0).map(d=><li key={d.date}>{registrationDate(d.date)}: {d.total}</li>)}</ul></article>}{data.activity.length?<ul>{data.activity.map((entry,i)=><li key={i}><strong>{entry.action==='attendance'?'Attendance corrected':entry.action==='complimentary'?'Pay/Free changed':'Payment instructions updated'}{entry.personName&&' · '+entry.personName}</strong> · {new Date(entry.occurredAt*1000).toLocaleString('en-GB',{timeZone:'Europe/Amsterdam'})}<p>{entry.reason}</p></li>)}</ul>:<p>No review changes yet.</p>}</details>
  </>}
  {edited&&<ReviewDialog key={edited.person.registrationId+edited.person.id+String(edited.finance)} {...edited}
   pending={saving} refreshing={refreshing} refreshError={refreshError} conflict={conflict} message={message} onRetry={retry}
   onSave={body=>void saveCorrection(body)} onCancel={()=>{if(!saving){setEdit(null);}}}/>}
 </section>;
}
