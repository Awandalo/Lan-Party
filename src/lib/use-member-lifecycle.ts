import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {useAuth} from './auth';
import type {AccountSnapshot} from './member-save';
import {hasFields,isInteger,isString,nullable} from './response-fields';
export function useMemberLifecycle(userId:string) {
 const auth=useAuth(),csrf=auth.session?.csrfToken,context=auth.session?.account.userId+':'+csrf+':'+userId;
 const canRead=auth.administration?.sections.includes('users'),revision=auth.administration?.revision;
 const current=useRef(context);
 useLayoutEffect(()=>{current.current=context;return()=>{current.current='';};},[context]);
 const [result,setResult]=useState<{context:string;data:AccountSnapshot|null}>({context:'',data:null});
 useEffect(()=>{
  if(!csrf||!canRead){return;}
  const abort=new AbortController();
  void (async()=>{try{
   const r=await fetch('/api/auth/lifecycle/status',{credentials:'same-origin',redirect:'error',headers:{'X-LAN-Request':'1'},signal:abort.signal});
   if(!r.ok){return;}
   const status:unknown=await r.json();
   if(!status||typeof status!=='object'||!('memberCommands'in status)||status.memberCommands!==true){return;}
   const member=await fetch('/api/auth/lifecycle/member',{method:'POST',credentials:'same-origin',redirect:'error',headers:{'Content-Type':'application/json','X-LAN-Request':'1','X-CSRF-Token':csrf},body:JSON.stringify({userId}),signal:abort.signal});
   if(!member.ok){return;}
   const body:unknown=await member.json();
   if(!abort.signal.aborted&&body&&typeof body==='object'&&'member'in body&&hasFields<AccountSnapshot>(body.member,{version:isInteger,issuedAt:isInteger,status:isString,origin:nullable(isString),invitationId:nullable(isString),eligible:isInteger})){setResult({context,data:body.member});}
  }catch{/* Member viewing/role editing remains available without lifecycle commands. */}})();
  return()=>abort.abort();
 },[csrf,canRead,revision,userId,context]);
 return {data:result.context===context?result.data:null,current:()=>current.current===context};
}
