import type {JsonValue} from '../src/lib/json-value';
import {isJsonObject,parseJsonValue,requestBytes} from './json-input';
import {eventEnvironmentEnabled} from './event-environment';
import {paymentInfoAction} from './payment-info-data';
import {paymentTrackingReady,updateBillPayment} from './event-payments-data';
import type {AuthenticationEnvironment} from './auth/http';
import {authOrigin,authRouteEnabled,validAuthMutation} from './auth/environment';
import {readSessionCookie} from './auth/cookies';
import {resolveSession} from './auth/sessions';
import {digestToken} from './auth/tokens';
import {sessionCsrfBytes} from './auth/csrf';
import {fromHex} from './auth/encoding';
import {EventError,eventActor} from './event-data';
import {memberActor} from './event-registration-data';
import {administrationPermissions} from './manage';
import {UUID} from './role-administration';
import {closurePreview,finalizationReady,finalizedEvent,finalizeEvent,paymentEmailChoiceReady} from './event-finalization-data';

const reply=(status:number,data:unknown)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','Vary':'Cookie, X-LAN-Session-Proof','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}});
export async function eventFinance(request:Request,env:AuthenticationEnvironment){
 const url=new URL(request.url),match=/^\/api\/event-finance\/([^/]+)(\/manage)?$/.exec(url.pathname);
 if(!match||!UUID.test(match[1])||!eventEnvironmentEnabled(request,env)||!authRouteEnabled(request,env,env.AUTH_SESSION_MODE)){return reply(404,{error:'Not found'});}
 const manager=!!match[2];
 if(request.method!=='GET'&&!(manager&&request.method==='POST')){return reply(405,{error:'Method not allowed'});}
 try{
  const origin=authOrigin(request,env);
  if(url.search||request.headers.has('Content-Encoding')||request.headers.get('X-LAN-Request')!=='1'||request.headers.has('Origin')&&request.headers.get('Origin')!==origin.origin||request.headers.has('Sec-Fetch-Site')&&request.headers.get('Sec-Fetch-Site')!=='same-origin'){return reply(403,{error:'Request rejected'});}
  const token=readSessionCookie(request),account=token?await resolveSession(env.DB,token,Math.floor(Date.now()/1000)):null;
  if(!token||!account||account.emailVerifiedAt===null){return reply(401,{error:'Please log in'});}
  const digest=await digestToken(token,'session'),proof=fromHex(request.headers.get('X-LAN-Session-Proof')??'',32),expected=await sessionCsrfBytes(digest,env.AUTH_RATE_LIMIT_SECRET);
  if(!proof||!crypto.subtle.timingSafeEqual(proof,expected)){return reply(409,{error:'Session changed. Reload before continuing'});}
  const permissions=manager?await administrationPermissions(env.DB,account.userId,Math.floor(Date.now()/1000)):[];
  if(manager&&!permissions.includes('events.manage_registrations')){return reply(403,{error:'Planner permission is required'});}
  if(!await finalizationReady(env.DB)){return reply(503,{error:'Event finalization is awaiting its database migration'});}
  if(request.method==='POST'){
   if(!env.AUTH_RATE_LIMIT_SECRET||!await validAuthMutation(request,origin.origin,digest,env.AUTH_RATE_LIMIT_SECRET)){return reply(403,{error:'Request rejected'});}
   const reader=request.body?.getReader();if(!reader){throw new EventError(400,'Invalid request');}
   const chunks:Array<Uint8Array>=[];let size=0;for(;;){const part=await reader.read();if(part.done){break;}const value=requestBytes(part.value);size+=value.byteLength;if(size>4096){await reader.cancel();throw new EventError(413,'Request too large');}chunks.push(value);}
   let raw:JsonValue;try{const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}raw=parseJsonValue(new TextDecoder('utf-8',{fatal:true,ignoreBOM:false}).decode(bytes));}catch{throw new EventError(400,'Invalid request');}
   if(!isJsonObject(raw)){throw new EventError(400,'Invalid request');}
   if(['payment-info-preview','send-payment-info'].includes(String(raw.action))){
    if(!permissions.includes('finance.manage')){return reply(403,{error:'Planner and Finance permissions are required'});}
    return reply(200,await paymentInfoAction(request,env,match[1],account.userId,digest,raw));
   }
   if(raw.action==='payment'){
    if(!permissions.includes('finance.manage')){return reply(403,{error:'Planner and Finance permissions are required'});}
    return reply(200,await updateBillPayment(env.DB,match[1],account.userId,digest,raw));
   }
   return reply(200,await finalizeEvent(env.DB,match[1],account.userId,digest,raw));
  }
  const final=await finalizedEvent(env.DB,match[1]);let data:unknown,revision:number|undefined;
  const canManagePayments=manager&&permissions.includes('finance.manage')&&await paymentTrackingReady(env.DB);
  if(manager){
   revision=Number(await env.DB.prepare('SELECT revision FROM event_management WHERE event_id=?').bind(match[1]).first('revision'));
   if(final){const bills=(await env.DB.prepare('SELECT id,owner_id AS owner,lines,total_cents AS totalCents,paid FROM event_bills WHERE event_id=? ORDER BY id').bind(match[1]).all()).results;data={finalized:true,revision,canManagePayments,skipPaymentEmails:final.skip_payment_emails===1,closedAt:final.closed_at,rentalCents:final.rental_cents,participantDays:final.participant_days,dailyRateCents:final.daily_rate_cents,bills:bills.map(b=>({...b,lines:parseJsonValue(String(b.lines))}))};}
   else {const {review,summary}=await closurePreview(env.DB,match[1],account.userId);revision=review.snapshot.state.revision;data={finalized:false,revision,canManagePayments,canSkipPaymentEmails:await paymentEmailChoiceReady(env.DB),title:review.snapshot.meta.title,ended:review.snapshot.state.ended,open:review.snapshot.state.open,...summary};}
  }else if(final){const bill=await env.DB.prepare('SELECT lines,total_cents AS totalCents,paid FROM event_bills WHERE event_id=? AND owner_id=?').bind(match[1],account.userId).first<{lines:string;totalCents:number;paid:number}>();data=bill?{finalized:true,closedAt:final.closed_at,dailyRateCents:final.daily_rate_cents,bill:{...bill,lines:parseJsonValue(bill.lines),paymentUrl:final.payment_url,instructions:final.instructions}}:{finalized:true,bill:null};}
  else {data={finalized:false};}
  const guard=manager?eventActor('events.manage_registrations')+(canManagePayments?' AND '+eventActor('finance.manage'):''):memberActor;
  const valid=revision===undefined?await env.DB.prepare(`SELECT 1 WHERE ${guard}`).bind(account.userId,digest).first():await env.DB.prepare(`SELECT 1 FROM event_management WHERE event_id=? AND revision=? AND ${guard}`).bind(match[1],revision,account.userId,digest,...canManagePayments?[account.userId,digest]:[]).first();
  if(!valid){return reply(409,{error:'Event or session changed. Reload before continuing'});}
  return reply(200,data);
 }catch(error){if(error instanceof EventError){return reply(error.status,{error:error.message});}return reply(503,{error:'Finalization could not be confirmed. Reload and check the event before trying again'});}
}
