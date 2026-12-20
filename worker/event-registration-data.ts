import type {JsonObject,JsonValue} from '../src/lib/json-value';
import {isJsonObject,parseJsonValue,parseStringArray} from './json-input';
import { hasAsciiControl } from '../src/lib/ascii-control';
import {finalizedEvent} from './event-finalization-data';
import {changeRegistration,indexRegistrationAttendance} from '../src/lib/registration-allocation';
import type {RegistrationPlace} from '../src/lib/event-registration';
import type {PreviewCommand,PreviewRegistrationState,Party,Group} from '../src/lib/registration-allocation';
import type {RegistrationDraft} from '../src/lib/event-registration';
import {EventError,eventActor} from './event-data';
import {mfaSessionCondition} from './auth/mfa-session';
import {UUID} from './uuid';
import {emailAddress} from './auth/accounts';

export async function registrationReady(db:D1Database){return !!await db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='event_registration_notifications'").first();}
export async function registrationCapacityReady(db:D1Database){return !!await db.prepare("SELECT 1 FROM pragma_table_info('event_registration_control') WHERE name='capacity'").first();}
export function storedRegistrationDraft(value:unknown):RegistrationDraft{
 const draft=parseJsonValue(String(value));
 if(!isJsonObject(draft)||!Array.isArray(draft.days)||!draft.days.every((day):day is string=>typeof day==='string')||!Array.isArray(draft.guests)){
  throw new EventError(503,'Registration history needs review before activation');
 }
 const guests=draft.guests.map(guest=>{
  if(!isJsonObject(guest)||typeof guest.id!=='string'||typeof guest.name!=='string'||typeof guest.email!=='string'||!Array.isArray(guest.days)||!guest.days.every((day):day is string=>typeof day==='string')){
   throw new EventError(503,'Registration history needs review before activation');
  }
  return {id:guest.id,name:guest.name,email:guest.email,days:guest.days};
 });
 return {days:draft.days,guests};
}
import {NAME_PREFIXES} from '../src/lib/name-prefixes';
type RegistrationMetaRow = Partial<{title:string;publication_status:string;registration_status:string;revision:number;sequence:number;ends_at:number;starts_at:number;now:number;registrationCapacity:number;max_guests:number;capacity:number;is_listed:number;rental_cents:number;anonymousTotal:number}>;
type RegistrationBatchRow = RegistrationMetaRow & Partial<{user_id:string;status:string;draft:string|null;name:string;prefix:string|null;day:string;person_id:string;state:string;queue_sequence:number;anonymous:number}>;
export interface RegistrationSnapshot {state:PreviewRegistrationState;meta:RegistrationMetaRow&{configurableCapacity:boolean;anonymousDays:Record<string,number>};members:Array<{id:string;name:string;prefix?:string}>}
export async function registrationSnapshot(db:D1Database,id:string):Promise<RegistrationSnapshot>{
 const configurableCapacity=await registrationCapacityReady(db);
 const result=await db.batch<RegistrationBatchRow>([
  db.prepare(`SELECT m.*,${configurableCapacity?'coalesce(c.capacity,m.capacity)':'m.capacity'} AS registrationCapacity,e.title,e.publication_status,e.registration_status,c.sequence,unixepoch() AS now,coalesce((SELECT total FROM anonymous_event_registrations WHERE event_id=e.id),0) AS anonymousTotal FROM event_management m JOIN events e ON e.id=m.event_id JOIN event_registration_control c ON c.event_id=m.event_id WHERE e.id=?`).bind(id),
  db.prepare(`SELECT r.id,r.user_id,r.status,p.draft,CASE WHEN u.status='active' THEN coalesce(n.nickname,'Member') ELSE 'Deactivated user' END AS name,CASE WHEN u.status='active' AND pfx.id IN (${NAME_PREFIXES.map(()=>'?').join(',')}) THEN pfx.label ELSE NULL END AS prefix FROM registrations r JOIN users u ON u.id=r.user_id LEFT JOIN event_registration_parties p ON p.registration_id=r.id LEFT JOIN user_nicknames n ON n.user_id=r.user_id LEFT JOIN name_prefixes pfx ON pfx.id=u.name_prefix_id WHERE r.event_id=? ORDER BY r.id`).bind(...NAME_PREFIXES.map(p=>p.id),id),
  db.prepare(`SELECT r.user_id,d.attendance_date AS day,p.person_id,p.state,p.queue_sequence FROM event_registration_places p JOIN registrations r ON r.id=p.registration_id JOIN event_days d ON d.id=p.event_day_id WHERE p.event_id=? AND r.status='registered' ORDER BY p.queue_sequence,p.person_id`).bind(id),
  db.prepare('SELECT d.attendance_date AS day,coalesce(a.total,0) AS anonymous FROM event_days d LEFT JOIN anonymous_day_registrations a ON a.event_day_id=d.id WHERE d.event_id=? ORDER BY d.attendance_date').bind(id)
 ]);
 const row=result[0].results[0];if(!row){throw new EventError(404,'Event not found');}
 const meta={...row,configurableCapacity,anonymousDays:Object.fromEntries(result[3].results.map(d=>[String(d.day),Number(d.anonymous)]))};
 if(result[1].results.some(p=>p.draft===null)){throw new EventError(503,'Registration history needs review before activation');}
 const parties:Array<Party>=result[1].results.map(p=>({...storedRegistrationDraft(p.draft),owner:String(p.user_id),active:p.status==='registered'}));
 const confirmed=new Map<string,Group>(),waiting=new Map<string,Group>();
 for(const row of result[2].results){
  const groups=row.state==='confirmed'?confirmed:waiting;
  const owner=String(row.user_id),day=String(row.day),sequence=Number(row.queue_sequence);
  const key=JSON.stringify([owner,day,sequence]);
  const group=groups.get(key)??{owner,day,sequence,people:[]};
  group.people.push(String(row.person_id));
  groups.set(key,group);
 }
 const state:PreviewRegistrationState={revision:Number(meta.revision),sequence:Number(meta.sequence),open:meta.registration_status==='open',ended:Number(meta.ends_at)<=Number(meta.now),cancelled:meta.publication_status==='cancelled',capacity:Number(meta.registrationCapacity),days:result[3].results.map(r=>String(r.day)),maxGuests:Number(meta.max_guests),parties,confirmed:[...confirmed.values()],waiting:[...waiting.values()],notices:[]};
 return {meta,state,members:result[1].results.map(p=>({id:String(p.user_id),name:String(p.name),...(Boolean(p.prefix) && {prefix:String(p.prefix)})}))};
}
export function registrationProjection(snapshot:RegistrationSnapshot,userId:string,manager=false,attendance=indexRegistrationAttendance(snapshot.state)){
 const {state,meta,members}=snapshot,party=state.parties.find(p=>p.owner===userId),places=attendance.places(userId);
 const crew=members.flatMap(m=>{
  const confirmed=attendance.confirmedDays(m.id,m.id),days=state.days.filter(day=>confirmed?.has(day));
  return days.length?[{...m,days}]:[];
 });
 // Anonymous attendance is historical evidence, not an occupied seat.
 const daily=state.days.map(day=>({date:day,...(attendance.countsByDay.get(day)??{confirmed:0,waiting:0}),capacity:state.capacity}));
 return {revision:state.revision,open:state.open&&!state.ended&&!state.cancelled,ended:state.ended,cancelled:state.cancelled,maxGuests:state.maxGuests,startsAt:Number(meta.starts_at),endsAt:Number(meta.ends_at),days:daily,own:party?{days:party.days,guests:party.guests,active:party.active,places}:null,crew,...(manager && {
  participants:registrationParticipants(snapshot,attendance,userId,places),
  total:attendance.total,
 }) };
}
function registrationParticipants({state,members}:RegistrationSnapshot,attendance:ReturnType<typeof indexRegistrationAttendance>,userId:string,ownPlaces:Array<RegistrationPlace>){
 const names=new Map(members.map(m=>[m.id,m.name]));
 return state.parties.flatMap(p=>{
  if(!p.active){return [];}
  const byPerson=new Map<string,Array<RegistrationPlace>>();
  for(const place of p.owner===userId?ownPlaces:attendance.places(p.owner)){
   const personPlaces=byPerson.get(place.personId)??[];
   personPlaces.push(place);byPerson.set(place.personId,personPlaces);
  }
  return [
   {id:p.owner,name:names.get(p.owner)??'Member',kind:'Member',owner:p.owner,places:byPerson.get(p.owner)??[]},
   ...p.guests.map(g=>({id:g.id,name:g.name,kind:'Invited guest',owner:p.owner,places:byPerson.get(g.id)??[]})),
  ];
 });
}
export const memberActor=`EXISTS(SELECT 1 FROM users u JOIN auth_sessions s ON s.user_id=u.id WHERE u.id=? AND s.token_digest=? AND u.status='active' AND u.email_verified_at IS NOT NULL AND u.updated_at<=unixepoch() AND s.auth_version=u.auth_version AND s.revoked_at IS NULL AND s.created_at<=unixepoch() AND s.expires_at>unixepoch() AND NOT EXISTS(SELECT 1 FROM account_lifecycle WHERE user_id=u.id) AND ${mfaSessionCondition})`;
function changedPlaces(before:PreviewRegistrationState,after:PreviewRegistrationState){
 const places=new Map<string,{owner:string;day:string;personId:string;status:string;sequence:number}>();
 for(const [status,groups] of [['confirmed',before.confirmed],['waitlisted',before.waiting]] as const){
  for(const {owner,day,people,sequence} of groups){
   for(const personId of people){places.set(JSON.stringify([owner,day,personId]),{owner,day,personId,status,sequence});}
  }
 }
 const upserts:Array<Group&{status:string}>=[];
 for(const [status,groups] of [['confirmed',after.confirmed],['waitlisted',after.waiting]] as const){
  for(const group of groups){
   const people=group.people.filter(personId=>{
    const key=JSON.stringify([group.owner,group.day,personId]),old=places.get(key);
    places.delete(key);
    return old?.status!==status||old.sequence!==group.sequence;
   });
   if(people.length){upserts.push({...group,people,status});}
  }
 }
 return {removed:[...places.values()],upserts};
}
function registrationWrites(db:D1Database,id:string,before:PreviewRegistrationState,after:PreviewRegistrationState,action:string,userId:string){
 const statements:Array<D1PreparedStatement>=[];
 const previousParties=new Map(before.parties.map(p=>[p.owner,p]));
 const parties=after.parties.flatMap(p=>{
  const old=previousParties.get(p.owner);
  let draft:string|null=null;
  if(!old||action==='save'&&p.owner===userId){
   const current=JSON.stringify({days:p.days,guests:p.guests});
   if(!old||current!==JSON.stringify({days:old.days,guests:old.guests})){draft=current;}
  }
  return draft!==null||old?.active!==p.active?[{owner:p.owner,active:p.active,draft,id:crypto.randomUUID()}]:[];
 });
 if(action==='save'&&previousParties.get(userId)?.active===false){
  // A re-registration replaces the selections retained by the cancellation.
  statements.push(db.prepare('DELETE FROM registration_days WHERE registration_id=(SELECT id FROM registrations WHERE event_id=? AND user_id=?)').bind(id,userId));
 }
 if(parties.length){
  const payload=JSON.stringify(parties);
  statements.push(db.prepare(`INSERT INTO registrations(id,user_id,event_id,status,registered_at,cancelled_at,created_at,updated_at)
   SELECT json_extract(value,'$.id'),json_extract(value,'$.owner'),?,CASE WHEN json_extract(value,'$.active')=1 THEN 'registered' ELSE 'cancelled' END,
   unixepoch(),CASE WHEN json_extract(value,'$.active')=1 THEN NULL ELSE unixepoch() END,unixepoch(),unixepoch() FROM json_each(?) WHERE 1
   ON CONFLICT(user_id,event_id) DO UPDATE SET status=excluded.status,
   cancelled_at=CASE WHEN registrations.status<>excluded.status THEN excluded.cancelled_at ELSE registrations.cancelled_at END,updated_at=excluded.updated_at`).bind(id,payload));
  if(parties.some(p=>p.draft!==null)){
   statements.push(db.prepare(`INSERT INTO event_registration_parties(registration_id,draft)
    SELECT r.id,json_extract(j.value,'$.draft') FROM json_each(?) j
    JOIN registrations r ON r.user_id=json_extract(j.value,'$.owner') AND r.event_id=?
    WHERE json_type(j.value,'$.draft')='text' ON CONFLICT(registration_id) DO UPDATE SET draft=excluded.draft`).bind(payload,id));
  }
 }
 if(after.cancelled){
  statements.push(db.prepare('DELETE FROM event_registration_places WHERE event_id=?').bind(id));
  return statements;
 }
 const {removed,upserts}=changedPlaces(before,after);
 if(removed.length){
  statements.push(db.prepare(`DELETE FROM event_registration_places WHERE event_id=? AND (registration_id,event_day_id,person_id) IN (
   SELECT r.id,d.id,json_extract(j.value,'$.personId') FROM json_each(?) j
   JOIN registrations r ON r.user_id=json_extract(j.value,'$.owner') AND r.event_id=?
   JOIN event_days d ON d.event_id=r.event_id AND d.attendance_date=json_extract(j.value,'$.day'))`).bind(id,JSON.stringify(removed),id));
 }
 if(upserts.length){
  statements.push(db.prepare(`INSERT INTO event_registration_places(registration_id,event_id,event_day_id,person_id,state,queue_sequence)
   SELECT r.id,?,d.id,person.value,json_extract(g.value,'$.status'),json_extract(g.value,'$.sequence')
   FROM json_each(?) g JOIN json_each(json_extract(g.value,'$.people')) person
   JOIN registrations r ON r.user_id=json_extract(g.value,'$.owner') AND r.event_id=?
   JOIN event_days d ON d.event_id=r.event_id AND d.attendance_date=json_extract(g.value,'$.day')
   WHERE 1 ON CONFLICT(registration_id,event_day_id,person_id) DO UPDATE SET state=excluded.state,queue_sequence=excluded.queue_sequence`).bind(id,JSON.stringify(upserts),id));
 }
 if(!removed.length&&!upserts.length){return statements;}
 const owners=JSON.stringify([...new Set([...removed,...upserts].map(p=>p.owner))]);
 // Leave cancelled selections in history. Existing confirmed selections
 // keep their timestamp, while new and promoted member places get a new one.
 statements.push(
  db.prepare(`DELETE FROM registration_days WHERE event_id=? AND registration_id IN (
   SELECT id FROM registrations WHERE event_id=? AND status='registered' AND user_id IN (SELECT value FROM json_each(?)))
   AND NOT EXISTS(SELECT 1 FROM event_registration_places p JOIN registrations r ON r.id=p.registration_id
    WHERE p.registration_id=registration_days.registration_id AND p.event_day_id=registration_days.event_day_id
    AND p.state='confirmed' AND p.person_id=r.user_id)`).bind(id,id,owners),
  db.prepare(`INSERT INTO registration_days
   SELECT p.registration_id,p.event_id,p.event_day_id,unixepoch() FROM event_registration_places p
   JOIN registrations r ON r.id=p.registration_id
   WHERE p.event_id=? AND r.status='registered' AND r.user_id IN (SELECT value FROM json_each(?)) AND p.state='confirmed' AND p.person_id=r.user_id
   AND NOT EXISTS(SELECT 1 FROM registration_days s WHERE s.registration_id=p.registration_id AND s.event_day_id=p.event_day_id)`).bind(id,owners),
 );
 return statements;
}
function draftInput(value:JsonValue):RegistrationDraft{
 if(!isJsonObject(value)){throw new EventError(400,'Check registration fields');}
 const {days,guests:guestInputs}=value;
 if(Object.keys(value).some(k=>!['days','guests'].includes(k))||!Array.isArray(days)||!Array.isArray(guestInputs)||guestInputs.length>20||days.length>31||!days.every((day):day is string=>typeof day==='string')){throw new EventError(400,'Check registration fields');}
 const guests=guestInputs.map(input=>{
  if(!isJsonObject(input)||Object.keys(input).some(k=>!['id','name','email','days'].includes(k))){throw new EventError(400,'Check guest details');}
  const {id,name,email,days}=input;
  if(typeof id!=='string'||!UUID.test(id)||typeof name!=='string'||typeof email!=='string'||hasAsciiControl(name+email)||!Array.isArray(days)||days.length>31||!days.every((day):day is string=>typeof day==='string')){throw new EventError(400,'Check guest details');}
  return {id,name,email,days};
 });
 try{for(const guest of guests){emailAddress(guest.email.trim());}}catch{throw new EventError(400,'Check guest email');}
 return {days,guests};
}
export async function mutateRegistration(db:D1Database,id:string,userId:string,digest:string,raw:JsonObject,manager:boolean){
 const action=String(raw.action);
 if(action!=='save'&&action!=='cancel'&&action!=='open'&&action!=='close'&&action!=='capacity'&&action!=='cancel-event'){
  throw new EventError(400,'Invalid registration request');
 }
 if(Object.keys(raw).some(k=>!['action','revision','operationId',...(action==='save'?['draft']:action==='capacity'?['capacity']:[])].includes(k))||manager===(action==='save'||action==='cancel')||!Number.isSafeInteger(raw.revision)||!UUID.test(String(raw.operationId))){throw new EventError(400,'Invalid registration request');}
 if(await finalizedEvent(db,id)){throw new EventError(409,'This event is permanently finalized');}
 const snapshot=await registrationSnapshot(db,id),{state,meta}=snapshot;
 if(meta.publication_status!=='published'||!manager&&meta.is_listed!==1){throw new EventError(409,'This event is not accepting changes');}
 if(action==='open'&&state.ended){throw new EventError(409,'An ended event cannot reopen registration');}
 if(action==='capacity'&&state.ended){throw new EventError(409,'An ended event cannot change capacity');}
 if(state.parties.length>=1000&&!state.parties.some(p=>p.owner===userId)&&action==='save'){throw new EventError(409,'Contact the organizer to register');}
 if(action==='capacity'&&!Number.isSafeInteger(raw.capacity)){throw new EventError(400,'Use a whole-number capacity');}
 const command:PreviewCommand=action==='save'?{action,owner:userId,draft:draftInput(raw.draft)}:action==='cancel'?{action,owner:userId}:action==='capacity'?{action,capacity:Number(raw.capacity)}:{action};
 let next:PreviewRegistrationState;try{next=changeRegistration(state,Number(raw.revision),command);}catch(error){throw new EventError(state.revision!==raw.revision?409:400,error instanceof Error?error.message:'Invalid registration change');}
 if(action==='capacity'&&!meta.configurableCapacity){throw new EventError(503,'Capacity changes are awaiting their database migration');}
 const sessionGuard=manager?eventActor(action==='cancel-event'?'events.cancel':'events.manage_registrations'):memberActor;
 const statements=[
  db.prepare(`UPDATE event_management SET revision=revision+1 WHERE event_id=? AND revision=? AND ${sessionGuard} AND ends_at=? AND max_guests=? AND capacity=? AND (SELECT count(*) FROM event_registration_operations WHERE actor_id=? AND occurred_at>unixepoch()-600)<20 AND EXISTS(SELECT 1 FROM events e WHERE e.id=event_management.event_id AND publication_status='published' ${manager?'':"AND registration_status='open' AND event_management.is_listed=1"}) ${['open','save','cancel','capacity'].includes(action)?'AND ends_at>unixepoch()':''}`).bind(id,state.revision,userId,digest,meta.ends_at,meta.max_guests,meta.capacity,userId),
  db.prepare("SELECT CASE WHEN changes()=1 THEN 1 ELSE json('Registration conflict') END"),
  db.prepare('INSERT INTO event_registration_operations(operation_id,event_id,actor_id,action,occurred_at,revision) VALUES (?,?,?,?,unixepoch(),?)').bind(raw.operationId,id,userId,action,next.revision),
  ...(action==='capacity'
   ?[db.prepare('UPDATE event_registration_control SET sequence=?,capacity=? WHERE event_id=? AND (sequence<>? OR capacity IS NOT ?)').bind(next.sequence,next.capacity,id,next.sequence,next.capacity)]
   :next.sequence===state.sequence?[]:[db.prepare('UPDATE event_registration_control SET sequence=? WHERE event_id=?').bind(next.sequence,id)]),
  db.prepare("UPDATE events SET registration_status=?,publication_status=CASE WHEN ?=1 THEN 'cancelled' ELSE publication_status END,updated_at=unixepoch() WHERE id=?").bind(next.open?'open':'closed',next.cancelled?1:0,id),
  ...registrationWrites(db,id,state,next,action,userId),
 ];
 for(const owner of new Set(next.notices.map(n=>n.owner))){statements.push(db.prepare('INSERT INTO event_registration_notifications(id,operation_id,user_id,event_id,created_at) VALUES (?,?,?,?,unixepoch())').bind(crypto.randomUUID(),raw.operationId,owner,id));}
 if(manager){statements.push(db.prepare('INSERT INTO event_activity(operation_id,occurred_at,actor_id,event_id,event_reference,event_title,operation,fields) VALUES (?,unixepoch(),?,?,?,?,?,?)').bind(raw.operationId,userId,id,id,String(meta.title),action==='cancel-event'?'event.cancel':'event.update',JSON.stringify([action==='capacity'?'capacity':'registration.'+action])));}
 try{await db.batch(statements);}catch(error){if(/malformed JSON|Registration conflict|UNIQUE constraint/i.test(String(error))){throw new EventError(409,'Event, session or registration changed, request already processed, or change limit reached. Reload before trying again; allow ten minutes after repeated changes.');}throw error;}
 return {revision:next.revision};
}

// One registered-days view for upcoming and past events. Apply only explicit
// organizer corrections; no inferred actual-attendance/no-show/history mode.
export async function effectiveRegisteredAttendance(db:D1Database,id:string,snapshot:RegistrationSnapshot,attendance=indexRegistrationAttendance(snapshot.state)){
 const {state,members}=snapshot;
 const ready=await db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='event_attendance_review'").first();
 const corrections=ready?(await db.prepare("SELECT r.user_id,v.person_id,v.removed_days,v.added_days FROM event_attendance_review v JOIN registrations r ON r.id=v.registration_id WHERE r.event_id=? AND r.status='registered'").bind(id).all<{user_id:string;person_id:string;removed_days:string;added_days:string}>()).results:[];
 // Person keys stay inside the Worker. Only anonymous aggregate guest counts
 // leave this helper; cancelled parties and removed guests cannot reappear.
 const activePeople=state.parties.flatMap(p=>p.active?[
  {owner:p.owner,id:p.owner,member:true},
  ...p.guests.map(g=>({owner:p.owner,id:g.id,member:false})),
 ]:[]);
 const correctionsByPerson=new Map(corrections.map(c=>[JSON.stringify([c.user_id,c.person_id]),c]));
 const counts={members:0,guests:0,total:0};
 const countsByDay=new Map(state.days.map(date=>[date,{date,members:0,guests:0,total:0}]));
 const memberDays=new Map<string,Array<string>>();
 for(const [key,person] of new Map(activePeople.map(person=>[JSON.stringify([person.owner,person.id]),person]))){
  const confirmedDays=attendance.confirmedDays(person.owner,person.id);
  const correction=correctionsByPerson.get(key);
  const removed=correction?parseStringArray(correction.removed_days):[],added=correction?parseStringArray(correction.added_days):[];
  const days=state.days.filter(day=>confirmedDays?.has(day)&&!removed.includes(day)||added.includes(day));
  if(!days.length){continue;}
  if(person.member){memberDays.set(person.id,days);}
  const kind=person.member?'members':'guests';
  counts[kind]++;counts.total++;
  for(const day of days){
   const daily=countsByDay.get(day);
   if(daily){daily[kind]++;daily.total++;}
  }
 }
 const crew=members.flatMap(member=>{const days=memberDays.get(member.id);return days?[{...member,days}]:[];});
 return {crew,crewCounts:{...counts,days:[...countsByDay.values()]}};
}
