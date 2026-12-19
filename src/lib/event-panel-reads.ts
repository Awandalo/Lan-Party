import type {RegistrationData} from './event-registration-api';
import type {FinanceData} from './event-finance';
import type {EventReviewData} from './event-review';

export interface EventPanelData {participants:RegistrationData;finance:FinanceData;review:EventReviewData}
export type EventPanel=keyof EventPanelData;
type Entry<K extends EventPanel>={data?:EventPanelData[K];at:number;abort:AbortController;pending?:Promise<EventPanelData[K]>};
class PanelRead<K extends EventPanel> {
 private entry?:Entry<K>;
 constructor(private readonly clock:()=>number=Date.now){}
 invalidate(){this.entry?.abort.abort();this.entry=undefined;}
 peek(){return this.entry?.data;}
 async read(load:(signal:AbortSignal)=>Promise<EventPanelData[K]>,invalidate:()=>void):Promise<EventPanelData[K]>{
  const existing=this.entry;
  if(existing?.pending){return existing.pending;}
  if(existing?.data&&this.clock()-existing.at<5000){return existing.data;}
  const entry:Entry<K>={data:existing?.data,at:existing?.at??0,abort:new AbortController()};
  this.entry=entry;
  const pending=Promise.resolve().then(()=>{
   if(entry.abort.signal.aborted){throw new DOMException('Event access changed','AbortError');}
   return load(entry.abort.signal);
  }).then(data=>{
   if(entry.abort.signal.aborted||this.entry!==entry){throw new DOMException('Event access changed','AbortError');}
   entry.data=data;entry.at=this.clock();entry.pending=undefined;return data;
  }).catch((error:unknown)=>{
   // A late response must not invalidate newer reads after an event/session switch.
   if(this.entry===entry){invalidate();}
   throw error;
  });
  entry.pending=pending;
  return pending;
 }
}

// Selected-event memory only; never persist staff participant/billing data.
export class EventPanelReads {
 private context:string;
 private readonly panels:{[K in EventPanel]:PanelRead<K>};
 constructor(clock:()=>number=Date.now,context=''){
  this.context=context;
  this.panels={review:new PanelRead(clock),participants:new PanelRead(clock),finance:new PanelRead(clock)};
 }
 synchronize(context:string){if(context!==this.context){this.invalidate();this.context=context;}}
 invalidate(){for(const panel of Object.values(this.panels)){panel.invalidate();}}
 peek<K extends EventPanel>(panel:K):EventPanelData[K]|undefined{return this.panels[panel].peek();}
 async read<K extends EventPanel>(panel:K,load:(signal:AbortSignal)=>Promise<EventPanelData[K]>):Promise<EventPanelData[K]>{
  if(!this.context){throw new DOMException('Event access changed','AbortError');}
  return this.panels[panel].read(load,()=>this.invalidate());
 }
}
