import {errorMessage} from '../lib/frontend-response';
import BillCalculationHelp from './BillCalculationHelp';
import SwitchInput from './SwitchInput';
import MemberBillGroup from './MemberBillGroup';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {useAuth} from '../lib/auth';
import {financeRequest,euro,filterBillsByPayment} from '../lib/event-finance';
import type {FinanceData,BillPaymentFilter} from '../lib/event-finance';
import './EventFinance.css';

function FinalizeConfirmation({revision,pending,message,early,empty,previewEmail,canSkipPaymentEmails,onConfirm,onReload}:{revision?:number;pending:boolean;message:string;early:boolean;empty:boolean;previewEmail:boolean;canSkipPaymentEmails:boolean;onConfirm:(skipPaymentEmails:boolean)=>void;onReload:()=>void}){
 const [acknowledgedRevision,setAcknowledgedRevision]=useState<number|null>(null),[skipPaymentEmails,setSkipPaymentEmails]=useState(false);
 const acknowledged=revision!==undefined&&acknowledgedRevision===revision;
 return <form className="finance-final-confirm" onSubmit={e=>{e.preventDefault();if(acknowledged){onConfirm(skipPaymentEmails);}}}><fieldset disabled={pending}>
  <h3>Finish event</h3>
  {early&&<p role="alert" className="review-note">This event has not ended yet. Finishing early closes registration now and permanently locks the current days and bills. No more registrations or attendance corrections will be possible.</p>}
  {empty&&<p role="status">No attendance is recorded. This will finish the event without bills or payment emails. The venue rental remains recorded as an organizational cost.</p>}
  <p>This closes registration and permanently locks attendance, Free attendance, payment instructions, the daily price and bill amounts. {!empty&&<>Members will see their own final bill. You can still record and correct payment status afterwards. </>} {!empty&&!skipPaymentEmails&&(previewEmail?'You can review the payment email next; nothing is sent until you confirm sending.':'Staff with Planner and Finance access can send payment information afterwards.')}</p>
  {!empty&&<><label className="finance-ack"><SwitchInput checked={skipPaymentEmails} disabled={!canSkipPaymentEmails} onChange={e=>setSkipPaymentEmails(e.target.checked)} aria-describedby="skip-payment-emails-help"/><span>Skip payment emails for this event</span></label><p id="skip-payment-emails-help">{!canSkipPaymentEmails?'This option is awaiting its database migration.':skipPaymentEmails?'Payment emails will be permanently disabled for this event. Final bills will still be visible on the website.':'Use this for a test event or to handle payment entirely outside email. This choice is locked when you finish.'}</p></>}
  <label className="finance-ack"><SwitchInput required checked={acknowledged} disabled={revision===undefined} onChange={e=>setAcknowledgedRevision(e.target.checked?revision??null:null)}/><span>I reviewed attendance and bills. Finalization is permanent.</span></label>
  {message&&<><p role="alert">{message}</p><button type="button" className="button button-secondary" onClick={onReload}>Reload latest review</button></>}
  <button type="submit" className="button" disabled={!acknowledged}>{pending?'Finishing…':skipPaymentEmails?'Finish event without payment emails':previewEmail?'Finish event & preview email':'Finish event'}</button>
 </fieldset></form>;
}
export default function EventFinance({id,title,onChange,mode='browse',onClosureConfirmed,onFinished,onBusyChange,initial,revision,load,onInvalidate}:{id:string;onInvalidate?:()=>void;title:string;onChange:()=>void;mode?:'browse'|'preview'|'confirm';initial?:FinanceData;load?:(signal:AbortSignal,force?:boolean)=>Promise<FinanceData>;revision?:number|null;onClosureConfirmed?:()=>void;onFinished?:(canEmail:boolean,emailsSkipped:boolean)=>void;onBusyChange?:(busy:boolean)=>void}){
 const auth=useAuth(),proof=auth.status==='ready'&&auth.administration?.status==='ready'?auth.session?.csrfToken:undefined,context=JSON.stringify([id,proof,auth.session?.account.userId,auth.administration?.revision,auth.administration?.authorization,auth.administration?.sections,revision]);
 const reader=useRef(load),current=useRef(context);
 useLayoutEffect(()=>{reader.current=load;current.current=context;},[load,context]);
 const recoveryHeading=useRef<HTMLHeadingElement>(null);
 const [state,setState]=useState<{context:string;data:FinanceData}|null>(()=>initial?{context,data:initial}:null),[retry,setRetry]=useState(0),[message,setMessage]=useState(''),[saving,setPending]=useState(false),[completedRead,setCompletedRead]=useState('');
 const [paymentFilter,setPaymentFilter]=useState<BillPaymentFilter>('all'),[confirmedEvent,setConfirmedEvent]=useState<string|null>(null);
 const requestKey=JSON.stringify([context,retry]),refreshing=!!proof&&requestKey!==completedRead;
 const data=state?.context===context?state.data:null,pending=saving||refreshing,closureConfirmed=confirmedEvent===id;
 useEffect(()=>{onBusyChange?.(pending);return()=>onBusyChange?.(false);},[pending,onBusyChange]);
 useEffect(()=>{if(closureConfirmed&&!pending){recoveryHeading.current?.focus();}},[closureConfirmed,pending]);
 useEffect(()=>{if(!proof){return;}const controller=new AbortController();(reader.current?reader.current(controller.signal,retry>0):financeRequest(id,proof,true,undefined,controller.signal)).then(data=>{if(!controller.signal.aborted){setCompletedRead(requestKey);setState({context,data});setMessage('');}}).catch((error:unknown)=>{if(!controller.signal.aborted){setCompletedRead(requestKey);setState(null);setMessage(error instanceof Error?error.message:'Finance details could not be loaded.');}});return()=>controller.abort();},[context,id,proof,retry,requestKey]);
 async function refreshBills(sessionProof:string,captured:string,finished:boolean){
  const latest=await financeRequest(id,sessionProof,true);
  if(current.current!==captured){return;}
  if(finished&&!latest.finalized){throw new Error('Final bills are still unavailable. Try loading them again.');}
  setState({context:captured,data:latest});
  onChange();
  if(finished){
   setConfirmedEvent(null);
   onFinished?.(!latest.skipPaymentEmails&&!!latest.canManagePayments&&latest.bills.some(bill=>bill.totalCents>0),!!latest.skipPaymentEmails);
  }
 }
 async function mutate(body:object,finished=false){
  if(!proof||!data||pending||closureConfirmed){return;}
  const captured=context;
  onInvalidate?.();setPending(true);setMessage('');
  try{
   await financeRequest(id,proof,true,{...body,revision:data.revision});
   if(finished){setConfirmedEvent(id);}
   if(current.current!==captured){return;}
   if(finished){onClosureConfirmed?.();}
   await refreshBills(proof,captured,finished);
  }catch(error){if(current.current===captured){setMessage(errorMessage(error,'The result could not be confirmed.'));}}
  finally{setPending(false);}
 }
 async function retryFinalBills(){
  if(!proof||pending){return;}
  const captured=context;
  setPending(true);setMessage('');
  try{await refreshBills(proof,captured,true);}
  catch(error){if(current.current===captured){setMessage(errorMessage(error,'The result could not be confirmed.'));}}
  finally{setPending(false);}
 }
 if(closureConfirmed){return <section aria-busy={pending}><h3 ref={recoveryHeading} tabIndex={-1}>Event finished</h3>
  <p role="status">Registration is closed and attendance is locked. {pending?'Loading final bills…':'Load the final bills to continue.'}</p>
  {message&&<p role="alert">{message}</p>}
  <button type="button" className="button button-secondary" disabled={!proof||pending} onClick={()=>void retryFinalBills()}>Retry loading final bills</button>
 </section>;}
 if(!data){return <section><h3>Finance</h3><p role="status">{message||'Loading bills…'}</p>{message&&<button type="submit" className="button button-secondary" onClick={()=>setRetry(n=>n+1)}>Check again</button>}</section>;}
 const activeFilter=data.finalized?paymentFilter:'all',bills=filterBillsByPayment(data.bills,activeFilter);
 return <section className="event-finance" aria-busy={refreshing}>{refreshing&&<p className="event-panel-refresh" role="status">Updating bills…</p>}<div className="finance-heading context-help-heading"><h3>{data.finalized?'Final bills & payments':'Bill preview'}</h3><BillCalculationHelp/></div>{data.finalized?<p>Finalized{typeof data.closedAt==='number'?' '+new Date(data.closedAt*1000).toLocaleString('en-GB',{timeZone:'Europe/Amsterdam'}):''}. Attendance and amounts are locked. Payment is recorded manually.</p>:<p>These are draft amounts. Finish the event to lock the calculation and publish members’ bills.</p>}
 {data.finalized&&data.skipPaymentEmails&&<p role="status">Payment emails were skipped for this event. Sending is permanently disabled.</p>}
 <dl className="finance-totals"><div><dt>Venue rental</dt><dd>{euro(data.rentalCents)}</dd></div><div><dt>Retained participant-days</dt><dd>{data.participantDays}</dd></div><div><dt>{data.finalized?'Locked daily price':'Estimated daily price'}</dt><dd>{euro(data.dailyRateCents)}</dd></div></dl>
 <div className="finance-payment-filters" role="group" aria-label="Filter bills by payment status">{(['all','paid','unpaid'] as const).map(filter=><button key={filter} type="button" className="button button-secondary" aria-pressed={activeFilter===filter} disabled={!data.finalized&&filter!=='all'} title={!data.finalized&&filter!=='all'?'Available after finalization':undefined} onClick={()=>setPaymentFilter(filter)}>{filter==='all'?'All':filter==='paid'?'Paid':'Unpaid'}{(data.finalized||filter==='all')&&' ('+filterBillsByPayment(data.bills,filter).length+')'}</button>)}</div>
 <p role="status">{bills.length} of {data.bills.length} bills{!data.finalized?' · Payment filters unlock after finalization.':''}</p>
 <div className="finance-bills">{bills.map((bill,i)=><MemberBillGroup key={bill.id??bill.owner??i} bill={bill} dailyRateCents={data.dailyRateCents} finalized={data.finalized} paymentPending={pending} onPaymentChange={data.finalized&&data.canManagePayments&&bill.id&&bill.owner!==null&&bill.totalCents>0?(paid)=>void mutate({action:'payment',billId:bill.id,paid}):undefined}/>)}</div>
 {!bills.length&&<p>{data.bills.length?'No bills match this payment filter.':'No member bills.'}</p>}
 {!data.finalized&&mode==='confirm'&&<FinalizeConfirmation revision={data.revision} pending={pending} message={message} early={!data.ended} empty={data.participantDays===0} previewEmail={!!data.canManagePayments&&data.bills.some(bill=>bill.totalCents>0)} canSkipPaymentEmails={!!data.canSkipPaymentEmails} onConfirm={skipPaymentEmails=>void mutate({action:'finalize',confirmation:title,acknowledgeEarly:!data.ended,skipPaymentEmails},true)} onReload={()=>setRetry(n=>n+1)}/>}
 {message&&mode!=='confirm'&&<><p role="alert">{message}</p><button type="submit" className="button button-secondary" disabled={pending} onClick={()=>setRetry(n=>n+1)}>Reload latest bills</button></>}
 </section>;
}
