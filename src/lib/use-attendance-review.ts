import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {EventReviewRequestError,eventReviewRequest} from './event-review';
import type {EventReviewData} from './event-review';
import {errorMessage} from './frontend-response';

interface ReviewRequests {
 id:string;
 proof?:string;
 revision?:number|null;
 authorizationRevision?:number;
 initial?:EventReviewData;
 load?:(signal:AbortSignal,force?:boolean)=>Promise<EventReviewData>;
 onInvalidate?:()=>void;
 onChange:()=>void;
}

const readFailure='Attendance review could not be loaded.';
const saveFailure='The result could not be confirmed.';
const accessLost=(error:unknown)=>error instanceof EventReviewRequestError&&[401,403,404].includes(error.status);

export function useAttendanceReview({id,proof,revision,authorizationRevision,initial,load,onInvalidate,onChange}:ReviewRequests){
 const [attempt,setAttempt]=useState(0);
 const key=JSON.stringify([revision,authorizationRevision,attempt]);
 const [snapshot,setSnapshot]=useState({key:initial&&!load?key:'',data:initial??null,error:''});
 const [saving,setSaving]=useState(false),[message,setMessage]=useState('');
 const live=useRef({key,load,onInvalidate,onChange});
 const write=useRef<AbortController|null>(null);
 useLayoutEffect(()=>{live.current={key,load,onInvalidate,onChange};},[key,load,onInvalidate,onChange]);
 useLayoutEffect(()=>()=>{write.current?.abort();},[]);
 const data=proof?snapshot.data:null;
 const refreshing=!!proof&&snapshot.key!==key;
 const refreshError=snapshot.key===key?snapshot.error:'';
 const retry=()=>setAttempt(current=>current+1);

 useEffect(()=>{
  if(!proof||!refreshing){return;}
  const controller=new AbortController();
  const current=()=>!controller.signal.aborted&&key===live.current.key;
  const read=live.current.load;
  const task=read?read(controller.signal,attempt>0):eventReviewRequest(id,proof,undefined,controller.signal);
  void task.then(data=>{
   if(current()){setSnapshot({key,data,error:''});}
  }).catch((error:unknown)=>{
   if(!current()){return;}
   // A conflicting read can mean authorization changed during the request.
   const discard=accessLost(error)||error instanceof EventReviewRequestError&&error.status===409;
   setSnapshot(previous=>({key,data:discard?null:previous.data,error:errorMessage(error,readFailure)}));
  });
  return ()=>controller.abort();
 },[id,proof,key,attempt,refreshing]);

 async function save(body:object){
  if(!proof||!data||data.finalized||refreshing||refreshError||write.current){return false;}
  const controller=new AbortController();
  write.current=controller;
  live.current.onInvalidate?.();
  setSaving(true);setMessage('');
  try{
   await eventReviewRequest(id,proof,{...body,revision:data.revision},controller.signal);
   if(controller.signal.aborted){return false;}
   retry();setMessage('Review saved.');live.current.onChange();
   return true;
  }catch(error){
   if(controller.signal.aborted){return false;}
   const errorText=errorMessage(error,saveFailure);
   if(accessLost(error)){
    setSnapshot({key:live.current.key,data:null,error:errorText});
   }else if(!(error instanceof EventReviewRequestError)||error.status!==400){
    setSnapshot(previous=>({...previous,key:live.current.key,error:errorText}));
   }else {setMessage(errorText);}
   return false;
  }finally{
   write.current=null;
   if(!controller.signal.aborted){setSaving(false);}
  }
 }

 function refreshAfterPayment(){
  retry();live.current.onChange();
 }
 return {data,refreshing,refreshError,saving,message,clearMessage:()=>setMessage(''),save,retry,refreshAfterPayment};
}
