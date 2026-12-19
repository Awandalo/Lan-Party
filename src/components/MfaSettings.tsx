import {useEffect,useState} from 'react';
import MfaEnrollment from './MfaEnrollment';
import MfaManagement from './MfaManagement';
import {readMfaStatus} from '../lib/mfa-status';
import type {MfaStatus} from '../lib/mfa-status';
export default function MfaSettings(props:{csrf:string;open:boolean;disabled:boolean;onOpen:()=>void;onToggle?:()=>void;onBusy:(value:boolean)=>void;onActivated:()=>Promise<boolean|void>;methods:{password:boolean}|null}){
 const [revision,setRevision]=useState(0);
 const [snapshot,setStatus]=useState<(MfaStatus&{csrf:string})|null>(null),[result,setResult]=useState<{csrf:string;revision:number;failed:boolean}|null>(null);
 const refreshing=result?.csrf!==props.csrf||result.revision!==revision,failed=!refreshing&&result.failed;
 const status=snapshot?.csrf===props.csrf?snapshot:null;
 useEffect(()=>{const controller=new AbortController();
  void readMfaStatus(AbortSignal.any([controller.signal,AbortSignal.timeout(15_000)])).then(body=>{if(!controller.signal.aborted){setStatus({...body,csrf:props.csrf});setResult({csrf:props.csrf,revision,failed:false});}}).catch(()=>{if(!controller.signal.aborted){setResult({csrf:props.csrf,revision,failed:true});}});
  return()=>controller.abort();
 },[props.csrf,revision]);
 if(status===null||failed){return <section className="mfa-enrollment security-mfa-section" aria-busy={!failed}><h2>Two-factor authentication</h2><div className="mfa-summary"><span>Authenticator app</span><span role="status" aria-label={failed?'MFA settings unavailable':'Checking MFA status…'}>{failed?'Unavailable':'Loading…'}</span></div>{failed&&<p>MFA settings are unavailable. Reload before trying again.</p>}</section>;}
 if(!status.enrollmentAvailable){return <section><h2>Two-factor authentication</h2><p>Authenticator: {status.enabled?'Enabled':'Not enabled'}. MFA settings are unavailable in this environment.</p></section>;}
 if(!props.methods){return <section className="mfa-enrollment security-mfa-section" aria-busy="true"><h2>Two-factor authentication</h2><div className="mfa-summary"><span>Authenticator app</span><span role="status" aria-label="Waiting for sign-in methods">Loading…</span></div></section>;}
 const ready={...props,disabled:props.disabled||refreshing,methods:props.methods,onActivated:async()=>{setRevision(n=>n+1);return props.onActivated();}};
 return status.enabled?<MfaManagement {...ready}/>:<MfaEnrollment {...ready}/>;
}
