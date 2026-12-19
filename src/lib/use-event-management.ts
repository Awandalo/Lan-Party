import {useEffect,useState} from 'react';
import {useAuth} from './auth';
import {financeRequest} from './event-finance';
import {useEventMutation,useEventRead} from './event-management';
import {EventPanelReads} from './event-panel-reads';
import {registrationRequest} from './event-registration-api';
import {eventReviewRequest} from './event-review';
import {loadParticipantAttendance} from './participant-attendance';

export function useEventManagement(status: string, search: string, selected: string | null) {
 const auth=useAuth();
 const query=new URLSearchParams({status,...(search && {search})});
 const read=useEventRead('/api/manage/events?'+query,'catalogue');
 const mutation=useEventMutation();
 const row=read.data?.events.find(event=>event.id===selected);
 const proof=auth.status==='ready'&&auth.administration?.status==='ready'?auth.session?.csrfToken:undefined;
 const context=proof&&row&&read.data?.canManageRegistrations?JSON.stringify([
  row.id,row.revision,auth.session?.account.userId,proof,auth.administration?.revision,
  auth.administration?.authorization,auth.administration?.sections,
 ]):'';
 const [cache,setCache]=useState(()=>({context,panels:new EventPanelReads(Date.now,context)}));
 let panels=cache.panels;
 if(cache.context!==context){
  panels=new EventPanelReads(Date.now,context);
  setCache({context,panels});
 }
 useEffect(()=>()=>panels.invalidate(),[panels]);

 function invalidate(){
  panels.invalidate();
  read.reload();
 }
 async function save(body:object,registrationEventId?:string){
  if(!await mutation.save(body,registrationEventId)){return false;}
  invalidate();
  return true;
 }
 // Tabs share requests until the selected event or its authorization changes.
 async function loadParticipants(_signal:AbortSignal,force=false){
  if(!row||!proof){throw new DOMException('Event access changed','AbortError');}
  if(force){panels.invalidate();}
  return panels.read('participants',signal=>loadParticipantAttendance(
   ()=>registrationRequest(row.id,proof,true,undefined,signal),
   ()=>eventReviewRequest(row.id,proof,undefined,signal),
  ));
 }
 async function loadFinance(_signal:AbortSignal,force=false){
  if(!row||!proof){throw new DOMException('Event access changed','AbortError');}
  if(force){panels.invalidate();}
  return panels.read('finance',signal=>financeRequest(row.id,proof,true,undefined,signal));
 }
 return {
  read,row,invalidate,mutation:{...mutation,save},
  participants:{initial:panels.peek('participants'),load:loadParticipants},
  finance:{initial:panels.peek('finance'),load:loadFinance,onInvalidate:()=>panels.invalidate()},
 };
}
