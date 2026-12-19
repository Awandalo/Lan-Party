import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {FinanceRequestError,financeRequest} from './event-finance';
import type {FinanceData} from './event-finance';
import {errorMessage} from './frontend-response';

interface FinanceRequests {
 id:string;
 proof?:string;
 revision?:number|null;
 authorizationRevision?:number;
 initial?:FinanceData;
 load?:(signal:AbortSignal,force?:boolean)=>Promise<FinanceData>;
 onInvalidate?:()=>void;
 onChange:()=>void;
 onClosureConfirmed?:()=>void;
 onFinished?:(canEmail:boolean,emailsSkipped:boolean)=>void;
}

type FinanceChange =
 | {action:'payment';billId:string;paid:boolean}
 | {action:'finalize';confirmation:string;acknowledgeEarly:boolean;skipPaymentEmails:boolean};

const accessLost=(error:unknown)=>error instanceof FinanceRequestError&&[401,403,404].includes(error.status);
const saveFailure='The result could not be confirmed.';

export function useEventFinance({id,proof,revision,authorizationRevision,initial,load,onInvalidate,onChange,onClosureConfirmed,onFinished}:FinanceRequests){
 const [attempt,setAttempt]=useState(0);
 const key=JSON.stringify([revision,authorizationRevision,attempt]);
 const [snapshot,setSnapshot]=useState<{key:string;data:FinanceData|null;error:string}>({key:'',data:initial??null,error:''});
 const [saving,setSaving]=useState(false),[message,setMessage]=useState('');
 const [followUp,setFollowUp]=useState<FinanceChange['action']|null>(null);
 const [closureConfirmed,setClosureConfirmed]=useState(false);
 const live=useRef({key,load,onInvalidate,onChange,onClosureConfirmed,onFinished});
 const write=useRef<AbortController|null>(null);
 useLayoutEffect(()=>{live.current={key,load,onInvalidate,onChange,onClosureConfirmed,onFinished};},
  [key,load,onInvalidate,onChange,onClosureConfirmed,onFinished]);
 useLayoutEffect(()=>()=>{write.current?.abort();},[]);

 const data=proof?snapshot.data:null;
 const refreshing=!!proof&&snapshot.key!==key;
 const refreshError=snapshot.key===key?snapshot.error:'';
 const retry=()=>setAttempt(current=>current+1);

 useEffect(()=>{
  if(!proof||saving||!refreshing){return;}
  const controller=new AbortController();
  const current=()=>!controller.signal.aborted&&key===live.current.key;
  const reader=live.current.load;
  // After a write, verify the saved result through a fresh GET.
  const task=reader&&!followUp?reader(controller.signal,attempt>0):financeRequest(id,proof,true,undefined,controller.signal);
  void task.then(latest=>{
   if(!current()){return;}
   if(closureConfirmed&&!latest.finalized){throw new Error('Final bills are still unavailable. Try loading them again.');}
   setSnapshot({key,data:latest,error:''});setMessage('');
   if(followUp){
    setFollowUp(null);
    live.current.onChange();
   }
   if(closureConfirmed){
    setClosureConfirmed(false);
    live.current.onFinished?.(!latest.skipPaymentEmails&&!!latest.canManagePayments&&latest.bills.some(bill=>bill.totalCents>0),!!latest.skipPaymentEmails);
   }
  }).catch((error:unknown)=>{
   if(!current()){return;}
   // A conflicting read can mean authorization changed during the request.
   const discard=accessLost(error)||error instanceof FinanceRequestError&&error.status===409;
   setSnapshot(previous=>({key,data:discard?null:previous.data,error:errorMessage(error,'Finance details could not be loaded.')}));
  });
  return ()=>controller.abort();
 },[id,proof,key,attempt,saving,refreshing,followUp,closureConfirmed]);

 async function save(change:FinanceChange){
  if(!proof||data?.revision===undefined||refreshing||refreshError||closureConfirmed||write.current){return;}
  const controller=new AbortController();
  write.current=controller;
  live.current.onInvalidate?.();
  setSaving(true);setMessage('');
  try{
   await financeRequest(id,proof,true,{...change,revision:data.revision},controller.signal);
   if(controller.signal.aborted){return;}
   setFollowUp(change.action);
   if(change.action==='finalize'){
    setClosureConfirmed(true);
    live.current.onClosureConfirmed?.();
   }
   retry();
  }catch(error){
   if(controller.signal.aborted){return;}
   const text=errorMessage(error,saveFailure);
   if(accessLost(error)){
    setSnapshot({key:live.current.key,data:null,error:text});
   }else if(!(error instanceof FinanceRequestError)||error.status!==400){
    setSnapshot(previous=>({...previous,key:live.current.key,error:text}));
   }else {setMessage(text);}
  }finally{
   write.current=null;
   if(!controller.signal.aborted){setSaving(false);}
  }
 }

 return {data,saving,refreshing,refreshError,message,closureConfirmed,retry,save};
}
