import BillCalculationHelp from './BillCalculationHelp';
import SwitchInput from './SwitchInput';
import MemberBillGroup from './MemberBillGroup';
import {useEffect,useRef,useState} from 'react';
import {useAuth} from '../lib/auth';
import {euro,filterBillsByPayment} from '../lib/event-finance';
import type {FinanceData,BillPaymentFilter} from '../lib/event-finance';
import {useEventFinance} from '../lib/use-event-finance';
import './EventFinance.css';

interface ConfirmationProps {
 revision?:number;
 pending:boolean;
 saving:boolean;
 refreshError:string;
 message:string;
 early:boolean;
 empty:boolean;
 previewEmail:boolean;
 canSkipPaymentEmails:boolean;
 onConfirm:(skipPaymentEmails:boolean)=>void;
 onReload:()=>void;
}

function FinalizeConfirmation({revision,pending,saving,refreshError,message,early,empty,previewEmail,canSkipPaymentEmails,onConfirm,onReload}:ConfirmationProps){
 const [acknowledgedRevision,setAcknowledgedRevision]=useState<number|null>(null),[skipPaymentEmails,setSkipPaymentEmails]=useState(false);
 const acknowledged=revision!==undefined&&acknowledgedRevision===revision;
 const skipEmails=canSkipPaymentEmails&&skipPaymentEmails;
 const blocked=pending||!!refreshError;
 return <form className="finance-final-confirm" onSubmit={e=>{e.preventDefault();if(acknowledged&&!blocked){onConfirm(skipEmails);}}}><fieldset disabled={pending}>
  <h3>Finish event</h3>
  {early&&<p role="alert" className="review-note">This event has not ended yet. Finishing early closes registration now and permanently locks the current days and bills. No more registrations or attendance corrections will be possible.</p>}
  {empty&&<p role="status">No attendance is recorded. This will finish the event without bills or payment emails. The venue rental remains recorded as an organizational cost.</p>}
  <p>This closes registration and permanently locks attendance, Free attendance, payment instructions, the daily price and bill amounts. {!empty&&<>Members will see their own final bill. You can still record and correct payment status afterwards.</>} {!empty&&!skipEmails&&(previewEmail?'You can review the payment email next; nothing is sent until you confirm sending.':'Staff with Planner and Finance access can send payment information afterwards.')}</p>
  {!empty&&<><label className="finance-ack"><SwitchInput checked={skipEmails} disabled={!canSkipPaymentEmails} onChange={e=>setSkipPaymentEmails(e.target.checked)} aria-describedby="skip-payment-emails-help"/><span>Skip payment emails for this event</span></label><p id="skip-payment-emails-help">{!canSkipPaymentEmails?'This option is awaiting its database migration.':skipEmails?'Payment emails will be permanently disabled for this event. Final bills will still be visible on the website.':'Use this for a test event or to handle payment entirely outside email. This choice is locked when you finish.'}</p></>}
  <label className="finance-ack"><SwitchInput required checked={acknowledged} disabled={revision===undefined||blocked} onChange={e=>setAcknowledgedRevision(e.target.checked?revision??null:null)}/><span>I reviewed attendance and bills. Finalization is permanent.</span></label>
  {(refreshError||message)&&<><p role="alert">{refreshError||message}</p><button type="button" className="button button-secondary" onClick={onReload}>Reload latest review</button></>}
  <button type="submit" className="button" disabled={blocked||!acknowledged}>{saving?'Finishing…':skipEmails?'Finish event without payment emails':previewEmail?'Finish event & preview email':'Finish event'}</button>
 </fieldset></form>;
}

interface EventFinanceProps {
 id:string;
 title:string;
 mode?:'browse'|'preview'|'confirm';
 initial?:FinanceData;
 revision?:number|null;
 load?:(signal:AbortSignal,force?:boolean)=>Promise<FinanceData>;
 onInvalidate?:()=>void;
 onChange:()=>void;
 onClosureConfirmed?:()=>void;
 onFinished?:(canEmail:boolean,emailsSkipped:boolean)=>void;
 onBusyChange?:(busy:boolean)=>void;
}

export default function EventFinance(props:EventFinanceProps){
 const {status,session,administration}=useAuth();
 const proof=status==='ready'&&administration?.status==='ready'?session?.csrfToken:undefined;
 const owner=JSON.stringify([props.id,proof,session?.account.userId,administration?.authorization,administration?.sections]);
 return <EventFinanceView key={owner} {...props} proof={proof} authorizationRevision={administration?.revision}/>;
}

function EventFinanceView({id,title,mode='browse',onBusyChange,proof,...requests}:EventFinanceProps&{proof?:string;authorizationRevision?:number}){
 const {data,saving,refreshing,refreshError,message,closureConfirmed,retry,save}=useEventFinance({id,proof,...requests});
 const recoveryHeading=useRef<HTMLHeadingElement>(null);
 const [paymentFilter,setPaymentFilter]=useState<BillPaymentFilter>('all');
 const pending=saving||refreshing;
 useEffect(()=>{onBusyChange?.(pending);return()=>onBusyChange?.(false);},[pending,onBusyChange]);
 useEffect(()=>{if(closureConfirmed&&!pending){recoveryHeading.current?.focus();}},[closureConfirmed,pending]);
 if(closureConfirmed){return <section aria-busy={pending}><h3 ref={recoveryHeading} tabIndex={-1}>Event finished</h3>
  <p role="status">Registration is closed and attendance is locked. {pending?'Loading final bills…':'Load the final bills to continue.'}</p>
  {refreshError&&<p role="alert">{refreshError}</p>}
  <button type="button" className="button button-secondary" disabled={!proof||pending} onClick={retry}>Retry loading final bills</button>
 </section>;}
 if(!data){return <section><h3>Finance</h3><p role="status">{refreshError||'Loading bills…'}</p>{refreshError&&<button type="button" className="button button-secondary" onClick={retry}>Check again</button>}</section>;}
 const activeFilter=data.finalized?paymentFilter:'all',bills=filterBillsByPayment(data.bills,activeFilter);
 const confirming=!data.finalized&&mode==='confirm';
 return <section className="event-finance" aria-busy={refreshing}>{refreshing&&<p className="event-panel-refresh" role="status">Updating bills…</p>}<div className="finance-heading context-help-heading"><h3>{data.finalized?'Final bills & payments':'Bill preview'}</h3><BillCalculationHelp/></div>{data.finalized?<p>Finalized{typeof data.closedAt==='number'?' '+new Date(data.closedAt*1000).toLocaleString('en-GB',{timeZone:'Europe/Amsterdam'}):''}. Attendance and amounts are locked. Payment is recorded manually.</p>:<p>These are draft amounts. Finish the event to lock the calculation and publish members’ bills.</p>}
 {data.finalized&&data.skipPaymentEmails&&<p role="status">Payment emails were skipped for this event. Sending is permanently disabled.</p>}
 <dl className="finance-totals"><div><dt>Venue rental</dt><dd>{euro(data.rentalCents)}</dd></div><div><dt>Retained participant-days</dt><dd>{data.participantDays}</dd></div><div><dt>{data.finalized?'Locked daily price':'Estimated daily price'}</dt><dd>{euro(data.dailyRateCents)}</dd></div></dl>
 <div className="finance-payment-filters" role="group" aria-label="Filter bills by payment status">{(['all','paid','unpaid'] as const).map(filter=><button key={filter} type="button" className="button button-secondary" aria-pressed={activeFilter===filter} disabled={!data.finalized&&filter!=='all'} title={!data.finalized&&filter!=='all'?'Available after finalization':undefined} onClick={()=>setPaymentFilter(filter)}>{filter==='all'?'All':filter==='paid'?'Paid':'Unpaid'}{(data.finalized||filter==='all')&&' ('+filterBillsByPayment(data.bills,filter).length+')'}</button>)}</div>
 <p role="status">{bills.length} of {data.bills.length} bills{!data.finalized?' · Payment filters unlock after finalization.':''}</p>
 <div className="finance-bills">{bills.map((bill,i)=>{
  const billId=bill.id;
  const canPay=data.finalized&&data.canManagePayments&&billId&&bill.owner!==null&&bill.totalCents>0;
  return <MemberBillGroup key={billId??bill.owner??i} bill={bill} dailyRateCents={data.dailyRateCents} finalized={data.finalized}
   paymentPending={pending||!!refreshError} onPaymentChange={canPay?paid=>void save({action:'payment',billId,paid}):undefined}/>;
 })}</div>
 {!bills.length&&<p>{data.bills.length?'No bills match this payment filter.':'No member bills.'}</p>}
 {confirming&&<FinalizeConfirmation revision={data.revision} pending={pending} saving={saving} refreshError={refreshError} message={message} early={!data.ended} empty={data.participantDays===0} previewEmail={!!data.canManagePayments&&data.bills.some(bill=>bill.totalCents>0)} canSkipPaymentEmails={!!data.canSkipPaymentEmails} onConfirm={skipPaymentEmails=>void save({action:'finalize',confirmation:title,acknowledgeEarly:!data.ended,skipPaymentEmails})} onReload={retry}/>}
 {!confirming&&(refreshError||message)&&<><p role="alert">{refreshError||message}</p><button type="button" className="button button-secondary" disabled={pending} onClick={retry}>Reload latest bills</button></>}
 </section>;
}
