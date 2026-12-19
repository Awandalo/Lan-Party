import {errorMessage} from '../lib/frontend-response';
import RegistrationRoster from './RegistrationRoster';
import {loadParticipantAttendance} from '../lib/participant-attendance';
import {eventReviewRequest} from '../lib/event-review';
import MinimumAttendanceCounter from './MinimumAttendanceCounter';
import EventAttendanceReview from './EventAttendanceReview';
import type {EventReviewData} from '../lib/event-review';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {useAuth} from '../lib/auth';
import {registrationRequest} from '../lib/event-registration-api';
import type {RegistrationData} from '../lib/event-registration-api';
import {registrationDate} from '../lib/event-registration';
import '../CSS/EventRegistration_style.css';
import '../CSS/EventParticipants_style.css';
export default function EventParticipants({id,onChange,minimumParticipants,initial,revision,load}:{id:string;onChange:()=>void;minimumParticipants:number;initial?:RegistrationData;load?:(signal:AbortSignal,force?:boolean)=>Promise<RegistrationData>;revision?:number|null}){
 const auth=useAuth(),proof=auth.status==='ready'&&auth.administration?.status==='ready'?auth.session?.csrfToken:undefined,context=JSON.stringify([id,proof,auth.session?.account.userId,auth.administration?.revision,auth.administration?.authorization,auth.administration?.sections,revision]);
 const reader=useRef(load),current=useRef(context);
 useLayoutEffect(()=>{reader.current=load;current.current=context;},[load,context]);
 const [reviewing,setReviewing]=useState(false),[switchContext,setSwitchContext]=useState(''),[reviewSeed,setReviewSeed]=useState<{context:string;data:EventReviewData}|null>(null);
 const switchRequest=useRef<AbortController|null>(null);
 const switching=!!context&&switchContext===context;
 useEffect(()=>()=>switchRequest.current?.abort(),[context]);
 const [state,setState]=useState<{context:string;data:RegistrationData}|null>(()=>initial?{context,data:initial}:null),[retry,setRetry]=useState(0),[day,setDay]=useState<string|null>(null),[message,setMessage]=useState(''),[saving,setPending]=useState(false),[completedRead,setCompletedRead]=useState(''),[capacity,setCapacity]=useState(()=>String(initial?.days[0]?.capacity??''));
 const requestKey=JSON.stringify([context,retry]),refreshing=!!proof&&requestKey!==completedRead;
 const data=state?.context===context?state.data:null,pending=saving||refreshing;
 useEffect(()=>{if(!proof){return;}const controller=new AbortController();(reader.current?reader.current(controller.signal,retry>0):loadParticipantAttendance(()=>registrationRequest(id,proof,true,undefined,controller.signal),()=>eventReviewRequest(id,proof,undefined,controller.signal))).then(data=>{if(!controller.signal.aborted){setCompletedRead(requestKey);setState({context,data});setMessage('');setCapacity(String(data.days[0]?.capacity??''));}}).catch((error:unknown)=>{if(!controller.signal.aborted){setCompletedRead(requestKey);setState(null);setMessage(error instanceof Error?error.message:'Participants could not be loaded.');}});return()=>controller.abort();},[context,id,proof,retry,requestKey]);
 async function action(body:object){if(!proof||!data||pending){return;}const captured=context;setPending(true);setMessage('');try{await registrationRequest(id,proof,true,{...body,revision:data.revision});if(current.current===captured){setState(null);setRetry(n=>n+1);onChange();}}catch(error){if(current.current===captured){setMessage(errorMessage(error,'The result could not be confirmed.'));}}finally{setPending(false);}}
 async function openReview(){
  if(reviewing||switching||pending||!proof){return;}
  const captured=context,controller=new AbortController();switchRequest.current?.abort();switchRequest.current=controller;setSwitchContext(context);setMessage('');
  try{const review=await eventReviewRequest(id,proof,undefined,controller.signal);if(!controller.signal.aborted&&current.current===captured){setReviewSeed({context:captured,data:review});setReviewing(true);}}
  catch(error){if(!controller.signal.aborted&&current.current===captured){setState(null);setReviewSeed(null);setMessage(errorMessage(error,'The result could not be confirmed.'));}}
  finally{if(!controller.signal.aborted&&current.current===captured){setSwitchContext('');}}
 }
 const tabs=<div className="event-sections" role="group" aria-label="Participant views"><button type="submit" className={!reviewing?'event-section-current':''} aria-pressed={!reviewing} disabled={switching} onClick={()=>setReviewing(false)}>Registrations</button><button type="submit" className={reviewing?'event-section-current':''} aria-pressed={reviewing} aria-disabled={switching||pending} aria-busy={switching} onClick={()=>void openReview()}>Attendance review</button></div>;
 if(reviewing){return <>{tabs}<EventAttendanceReview id={id} revision={revision} initial={reviewSeed?.context===context?reviewSeed.data:undefined} onChange={()=>{setRetry(n=>n+1);onChange();}}/></>;}
 if(!data){return <section><h3>Participants</h3><p role="status">{message||'Loading participants…'}</p><button type="submit" className="button button-secondary" onClick={()=>setRetry(n=>n+1)}>Check again</button></section>;}
 const people=(data.participants??[]).filter(p=>!day||p.places.some(x=>x.day===day));
 return <>{tabs}<section className="event-participants" aria-busy={refreshing}>{refreshing&&<p className="event-panel-refresh" role="status">Updating participants…</p>}<h3>Participants</h3><div className="participant-counters">{data.days.map(d=><button key={d.date} type="button" className={'participant-counter'+(day===d.date?' selected':'')} aria-pressed={day===d.date} onClick={()=>setDay(d.date)}><span className="participant-ring" style={{background:`conic-gradient(var(--accent) ${Math.min(100,d.confirmed/d.capacity*100)}%, var(--border) 0)`}}><span><strong>{d.confirmed}</strong><small>of {d.capacity}</small></span></span><strong>{registrationDate(d.date)}</strong><small>{d.waiting} waiting</small></button>)}<MinimumAttendanceCounter days={data.days} minimum={minimumParticipants} people={data.total??0} selected={!day} onSelect={()=>setDay(null)}/></div>
 <p>{data.attendanceReviewed&&<>Reviewed attendance is applied to these counts and dates. </>}One person attending every event day counts as 1 toward the minimum. Shorter stays count proportionally; confirmed guests count too.</p>{!data.ended&&!data.cancelled&&<div className="participant-controls"><button type="submit" className="button button-secondary" disabled={pending} onClick={()=>void action({action:data.open?'close':'open'})}>{data.open?'Close registration':'Reopen registration'}</button><label>Places per day<input type="number" min={1} max={100_000} value={capacity} onChange={e=>setCapacity(e.target.value)}/></label><button type="submit" className="button button-secondary" disabled={pending||data.cancelled||data.ended} onClick={()=>void action({action:'capacity',capacity:Number(capacity)})}>Update capacity</button></div>}{message&&<p role="status">{message}</p>}
 <RegistrationRoster people={people} day={day} reviewed={!!data.attendanceReviewed} onShowAll={()=>setDay(null)}/></section></>;
}
