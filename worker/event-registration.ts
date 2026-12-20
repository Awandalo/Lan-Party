import type {JsonValue} from '../src/lib/json-value';
import {isJsonObject,parseJsonValue,requestBytes} from './json-input';
import {eventEnvironmentEnabled} from './event-environment';
import type {AuthenticationEnvironment} from './auth/http';
import {authOrigin,authRouteEnabled,validAuthMutation} from './auth/environment';
import {readSessionCookie} from './auth/cookies';
import {resolveSession} from './auth/sessions';
import {digestToken} from './auth/tokens';
import {sessionCsrfBytes} from './auth/csrf';
import {fromHex} from './auth/encoding';
import {administrationPermissions} from './manage';
import {EventError,eventActor} from './event-data';
import {effectiveRegisteredAttendance,registrationReady,registrationSnapshot,registrationProjection,mutateRegistration,memberActor} from './event-registration-data';
import {UUID} from './uuid';
import {deliverRegistrationNotifications} from './event-registration-mail';
import {achievementsReady,memberAchievementRanks} from './achievement-data';
import {indexRegistrationAttendance} from '../src/lib/registration-allocation';

const reply=(status:number,data:unknown)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','Vary':'Cookie, X-LAN-Session-Proof','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}});
export async function eventRegistration(request:Request,env:AuthenticationEnvironment,ctx:ExecutionContext){
 const url=new URL(request.url),match=/^\/api\/(event-registration|event-participants)\/([^/]+)$/.exec(url.pathname);
 if(!match||!UUID.test(match[2])||!eventEnvironmentEnabled(request,env)||!authRouteEnabled(request,env,env.AUTH_SESSION_MODE)){return reply(404,{error:'Not found'});}
 if(!['GET','POST'].includes(request.method)){return reply(405,{error:'Method not allowed'});}
 try{
  const origin=authOrigin(request,env);
  if(url.search||request.headers.has('Content-Encoding')||request.headers.get('X-LAN-Request')!=='1'||request.headers.has('Origin')&&request.headers.get('Origin')!==origin.origin||request.headers.has('Sec-Fetch-Site')&&request.headers.get('Sec-Fetch-Site')!=='same-origin'){return reply(403,{error:'Request rejected'});}
  const token=readSessionCookie(request),account=token?await resolveSession(env.DB,token,Math.floor(Date.now()/1000)):null;
  if(!token||!account||account.emailVerifiedAt===null){return reply(401,{error:'Please log in'});}
  const digest=await digestToken(token,'session'),proof=fromHex(request.headers.get('X-LAN-Session-Proof')??'',32),expected=await sessionCsrfBytes(digest,env.AUTH_RATE_LIMIT_SECRET);
  if(!proof||!crypto.subtle.timingSafeEqual(proof,expected)){return reply(409,{error:'Session changed. Reload before continuing'});}
  const manager=match[1]==='event-participants';
  const permissions=manager?await administrationPermissions(env.DB,account.userId,Math.floor(Date.now()/1000)):[];
  if(manager&&!permissions.includes('events.manage_registrations')){return reply(403,{error:'Participant access is restricted'});}
  if(!await registrationReady(env.DB)){return reply(503,{error:'Registration is awaiting its database migration'});}
  if(request.method==='GET'){
   const snapshot=await registrationSnapshot(env.DB,match[2]);
   if(!manager&&(snapshot.meta.publication_status!=='published'||snapshot.meta.is_listed!==1)){return reply(404,{error:'Event not found'});}
   const attendance=indexRegistrationAttendance(snapshot.state);
   const data={...registrationProjection(snapshot,account.userId,manager,attendance),...(!manager && await effectiveRegisteredAttendance(env.DB,match[2],snapshot,attendance))};
   if(await achievementsReady(env.DB)){
    const ids=[...data.crew.map(m=>m.id),...(data.participants??[]).filter(p=>p.kind==='Member').map(p=>p.id)];
    const badges=(await env.DB.prepare("SELECT s.user_id,s.selected_code FROM member_achievement_showcase s JOIN users u ON u.id=s.user_id WHERE u.status='active' AND s.user_id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(ids)).all<{user_id:string;selected_code:string|null}>()).results;
    const ranks=await memberAchievementRanks(env.DB,ids);
    const badge=(id:string)=>{const code=badges.find(b=>b.user_id===id)?.selected_code;return code&&ranks.get(id)?.earned.has(code)?code:null;};
    data.crew=data.crew.map(m=>({...m,badgeCode:badge(m.id),rankCode:ranks.get(m.id)?.rankCode??null}));
    if(data.participants){data.participants=data.participants.map(p=>p.kind==='Member'?{...p,badgeCode:badge(p.id),rankCode:ranks.get(p.id)?.rankCode??null}:p);}
   }
   // A separate final authority read fences revocation during the data snapshot.
   if(!await env.DB.prepare(`SELECT 1 FROM event_management m JOIN events e ON e.id=m.event_id WHERE m.event_id=? AND m.revision=? ${manager?'':"AND e.publication_status='published' AND m.is_listed=1"} AND ${manager?eventActor('events.manage_registrations'):memberActor}`).bind(match[2],snapshot.state.revision,account.userId,digest).first()){return reply(401,{error:'Please log in again'});}
   return reply(200,data);
  }
  if(!env.AUTH_RATE_LIMIT_SECRET||!await validAuthMutation(request,origin.origin,digest,env.AUTH_RATE_LIMIT_SECRET)){return reply(403,{error:'Request rejected'});}
  const reader=request.body?.getReader();if(!reader){throw new EventError(400,'Invalid request');}
  let size=0,body='';const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:false});
  for(;;){const part=await reader.read();if(part.done){break;}const value=requestBytes(part.value);size+=value.byteLength;if(size>32_768){await reader.cancel();throw new EventError(413,'Request too large');}body+=decoder.decode(value,{stream:true});}
  let raw:JsonValue;try{raw=parseJsonValue(body+decoder.decode());}catch{throw new EventError(400,'Invalid request');}
  if(!isJsonObject(raw)){throw new EventError(400,'Invalid request');}
  if(manager&&raw.action==='cancel-event'){throw new EventError(400,'Use Overview and confirm the event name to cancel');}
  const result=await mutateRegistration(env.DB,match[2],account.userId,digest,raw,manager);
  ctx.waitUntil(deliverRegistrationNotifications(request,env,String(raw.operationId)));
  return reply(200,result);
 }catch(error){if(error instanceof EventError){return reply(error.status,{error:error.message});}return reply(503,{error:'Registration could not be confirmed. Reload before trying again'});}
}
