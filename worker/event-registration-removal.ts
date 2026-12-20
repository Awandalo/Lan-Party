import {changeRegistration} from '../src/lib/registration-allocation';
import {registrationSnapshot} from './event-registration-data';

const openRegistrations=`SELECT m.event_id FROM registrations r
 JOIN event_management m ON m.event_id=r.event_id JOIN events e ON e.id=m.event_id
 WHERE r.user_id=? AND e.registration_status='open' AND e.publication_status<>'cancelled' AND m.ends_at>unixepoch()`;

// Historical totals and private rows are handled by the deletion transaction.
// Only open registrations need an allocation snapshot to release places.
export async function registrationRemoval(db:D1Database,userId:string){
 const events=(await db.prepare(openRegistrations).bind(userId).all<{event_id:string}>()).results;
 const statements:Array<D1PreparedStatement>=[],operations:Array<string>=[],planned:Array<string>=[];
 for(const {event_id:id} of events){
  const {state}=await registrationSnapshot(db,id);
  if(!state.open||state.ended||state.cancelled){continue;}
  state.parties=state.parties.filter(p=>p.owner!==userId);state.confirmed=state.confirmed.filter(g=>g.owner!==userId);state.waiting=state.waiting.filter(g=>g.owner!==userId);
  const next=changeRegistration(state,state.revision,{action:'open'});
  planned.push(id);
  statements.push(
   db.prepare(`UPDATE event_management SET revision=revision+1 WHERE event_id=? AND revision=? AND event_id IN (${openRegistrations})`).bind(id,state.revision,userId),
   db.prepare("SELECT CASE WHEN changes()=1 THEN 1 ELSE json('Registration conflict') END"),
  );
  const promotedOwners=new Set(next.notices.map(n=>n.owner));
  if(!promotedOwners.size){continue;}
  const operation=crypto.randomUUID();operations.push(operation);
  statements.push(
   db.prepare("INSERT INTO event_registration_operations VALUES (?,?,NULL,'cancel',unixepoch(),?)").bind(operation,id,next.revision),
  );
  const groups=JSON.stringify([...next.confirmed.map(g=>({...g,status:'confirmed'})),...next.waiting.map(g=>({...g,status:'waitlisted'}))]);
  // Preserve the removed party until the existing deletion code records its
  // historical anonymous totals; only other parties' places are updated here.
  statements.push(
   db.prepare('DELETE FROM event_registration_places WHERE event_id=? AND registration_id NOT IN (SELECT id FROM registrations WHERE user_id=?)').bind(id,userId),db.prepare(`INSERT INTO event_registration_places SELECT r.id,?,d.id,person.value,json_extract(g.value,'$.status'),json_extract(g.value,'$.sequence') FROM json_each(?) g JOIN json_each(json_extract(g.value,'$.people')) person JOIN registrations r ON r.user_id=json_extract(g.value,'$.owner') AND r.event_id=? JOIN event_days d ON d.event_id=r.event_id AND d.attendance_date=json_extract(g.value,'$.day')`).bind(id,groups,id),
   db.prepare(`INSERT OR IGNORE INTO registration_days SELECT p.registration_id,p.event_id,p.event_day_id,unixepoch() FROM event_registration_places p JOIN registrations r ON r.id=p.registration_id WHERE p.event_id=? AND p.state='confirmed' AND p.person_id=r.user_id AND r.user_id<>?`).bind(id,userId),
  );
  for(const owner of promotedOwners){statements.push(db.prepare('INSERT INTO event_registration_notifications(id,operation_id,user_id,event_id,created_at) VALUES (?,?,?,?,unixepoch())').bind(crypto.randomUUID(),operation,owner,id));}
 }
 // A registration may open after planning. Abort rather than release seats
 // without applying the same waitlist policy to the newly opened event.
 statements.unshift(db.prepare(`SELECT CASE WHEN NOT EXISTS(
  ${openRegistrations} AND m.event_id NOT IN (SELECT value FROM json_each(?))
 ) THEN 1 ELSE json('Registration conflict') END`).bind(userId,JSON.stringify(planned)));
 return {statements,operations};
}
