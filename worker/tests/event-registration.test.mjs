import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {local} from './helpers/role-fixture.mjs';
const call=(f,id,u,body,manager=false,headers={})=>f.request((manager?'event-participants/':'event-registration/')+id,u,body,{'X-LAN-Session-Proof':u?.csrf??'','X-CSRF-Token':u?.csrf??'',...headers});
async function setup(f,capacity=3){
 const admin=await f.user({genuine:true}),a=await f.user(),b=await f.user(),c=await f.user(),l=randomUUID();
 await f.sql("INSERT INTO locations(id,name,address_line,postal_code,city,country_code,capacity,default_rental_cents,created_at,updated_at) VALUES (?,'Fictional Hall','Example 1','0000 AA','Example','NL',?,100,0,0)",l,capacity).run();
 const r=await f.request('manage/events',admin,{action:'create',operationId:randomUUID(),locationId:l,locationRevision:0,title:'Fictional registration LAN',description:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Welcome'}]}]},startsAt:Date.parse('2030-11-01T17:00Z')/1000,endsAt:Date.parse('2030-11-03T19:00Z')/1000,minimumParticipants:1,maxGuests:2},{'X-LAN-Session-Proof':admin.csrf,'X-CSRF-Token':admin.csrf});
 assert.equal(r.status,200,await r.clone().text());const {id}=await r.json();
 await f.sql("UPDATE events SET publication_status='published' WHERE id=?",id).run();await f.sql('UPDATE event_management SET is_listed=1 WHERE event_id=?',id).run();
 const read=async(u=a,manager=false)=>{const r=await call(f,id,u,undefined,manager);assert.equal(r.status,200,await r.clone().text());return r.json();};
 const change=async(u,action,extra={},manager=false,headers={})=>{const s=await read(u,manager);return call(f,id,u,{action,revision:s.revision,operationId:randomUUID(),...extra},manager,headers);};
 assert.equal((await change(admin,'open',{},true)).status,200);
 return {id,admin,a,b,c,read,change,days:(await read()).days.map(d=>d.date)};
}
const guest=(days,email='guest@example.test')=>({id:randomUUID(),name:'Fictional Guest',email,days});
void test('malformed registration drafts leave the saved registration and revision intact',()=>local(async f=>{
 const {id,a,read,change,days}=await setup(f);
 const g=guest([days[1]]);
 const valid={days:[days[0]],guests:[g]};
 assert.equal((await change(a,'save',{draft:valid})).status,200);
 const before=await read();
 const invalidDrafts=[
  ['non-object draft',null],
  ['unexpected draft field',{...valid,extra:true}],
  ['mixed member days',{...valid,days:[days[0],0]}],
  ['non-array guests',{...valid,guests:{}}],
  ['non-object guest',{...valid,guests:[null]}],
  ['invalid guest ID',{...valid,guests:[{...g,id:'invalid'}]}],
  ['non-string guest name',{...valid,guests:[{...g,name:4}]}],
  ['invalid guest email',{...valid,guests:[{...g,email:'missing-domain'}]}],
  ['mixed guest days',{...valid,guests:[{...g,days:[days[1],false]}]}],
 ];
 for(const [label,draft] of invalidDrafts){
  const operationId=randomUUID();
  const response=await call(f,id,a,{action:'save',revision:before.revision,operationId,draft});
  assert.equal(response.status,400,label);
  assert.equal(await f.sql('SELECT 1 FROM event_registration_operations WHERE operation_id=?',operationId).first(),null,label);
 }
 const after=await read();
 assert.equal(after.revision,before.revision);
 assert.deepEqual(after.own,before.own);
},29));
void test('real D1 persists independent guest days, private own view and confirmed-only member roster',()=>local(async f=>{
 const {id,a,b,admin,read,change,days}=await setup(f);const g=guest([days[1]]),before=await read();
 const r=await change(a,'save',{draft:{days:[days[0]],guests:[g]}});assert.equal(r.status,200,await r.clone().text());
 const ack=await r.json();assert.deepEqual(ack,{revision:before.revision+1});
 const own=await read();assert.equal(own.revision,ack.revision);assert.equal(own.own.guests[0].email,g.email);assert.equal(own.own.places.length,2);assert.deepEqual(own.crew.map(m=>m.days),[[days[0]]]);
 const other=await read(b);assert.equal(other.own,null);assert.equal(JSON.stringify(other).includes(g.email),false);assert.equal(JSON.stringify(other).includes(g.name),false);
 const manage=await read(admin,true);assert.equal(manage.total,2);assert.equal(manage.participants.length,2);assert.equal(manage.days[1].confirmed,1);assert.equal(JSON.stringify(manage).includes(g.email),false);
 assert.equal((await call(f,id,null)).status,401);
 const publicEvent=await(await f.request('events/'+id)).json();assert.equal(publicEvent.event.days[0].remaining,2);assert.equal(publicEvent.event.days[1].remaining,2);
 assert.equal((await call(f,id,b,undefined,true)).status,403);
},29));
void test('session revocation, credential generation, closure and permission loss inside the commit window fence writes',async()=>{
 for(const fence of ['session','generation','close','permission']){await local(async f=>{
  const {id,a,admin,read,days}=await setup(f),manager=fence==='permission',u=manager?admin:a,s=await read(u,manager);
  const response=await call(f,id,u,{action:manager?'close':'save',revision:s.revision,operationId:randomUUID(),...(!manager && {draft:{days,guests:[]}})},manager,{'X-Fixture-Registration-Fence':fence,'X-Fixture-Actor':u.id,'X-Fixture-Digest':u.digest,'X-Fixture-Event':id});
  assert.equal(response.status,409,await response.clone().text());assert.equal(await f.sql("SELECT count(*) n FROM event_registration_operations WHERE event_id=? AND action<>'open'",id).first('n'),0);
 },29);}
});
void test('manual cancellation retains history, cancels all groups and records one notification per responsible member',()=>local(async f=>{
 const {id,a,b,admin,read,change,days}=await setup(f,1);
 assert.equal((await change(a,'save',{draft:{days,guests:[]}})).status,200);assert.equal((await change(b,'save',{draft:{days,guests:[]}})).status,200);
 const before=await read(admin,true),op=randomUUID();
 assert.equal((await call(f,id,admin,{action:'cancel-event',revision:before.revision,operationId:randomUUID()},true)).status,400);
 const response=await f.request('manage/events',admin,{action:'cancel',id,revision:before.revision,operationId:op,confirmation:'Fictional registration LAN'},{'X-LAN-Session-Proof':admin.csrf,'X-CSRF-Token':admin.csrf});assert.equal(response.status,200,await response.clone().text());
 const after=await read(admin,true);assert.equal(after.cancelled,true);assert.equal(after.total,0);assert.equal(after.participants.length,0);assert.equal(await f.sql('SELECT count(*) n FROM event_registration_notifications WHERE operation_id=?',op).first('n'),2);
 assert.equal(await f.sql('SELECT registration_recorded FROM events WHERE id=?',id).first('registration_recorded'),1);assert.equal((await f.request('events/'+id)).status,404);
 assert.equal((await change(admin,'open',{},true)).status,409);
},29));
void test('0029 backfills legacy member intent and preserves foundation rows; failure rolls back all new objects',()=>local(async f=>{
 const admin=await f.user({genuine:true}),l=randomUUID(),id=randomUUID(),d=randomUUID(),r=randomUUID();
 await f.sql("INSERT INTO locations(id,name,created_at,updated_at) VALUES (?,'Fictional preserved venue',0,0)",l).run();
 await f.sql("INSERT INTO events(id,location_id,slug,title,description,created_at,updated_at) VALUES (?,?,?,'Preserved event','Welcome',0,0)",id,l,id).run();
 await f.sql("INSERT INTO event_management(event_id,starts_at,ends_at,venue,capacity,max_guests) VALUES (?,1,2,'{}',3,1)",id).run();
 await f.sql("INSERT INTO event_days(id,event_id,attendance_date,starts_at,ends_at,sort_order,created_at,updated_at) VALUES (?,?,'2030-11-01',1,2,0,0,0)",d,id).run();
 await f.sql('INSERT INTO registrations(id,user_id,event_id,registered_at,created_at,updated_at) VALUES (?,?,?,0,0,0)',r,admin.id,id).run();await f.sql('INSERT INTO registration_days VALUES (?,?,?,0)',r,id,d).run();
 const before=await f.sql('SELECT * FROM registrations WHERE id=?',r).first();
 await assert.rejects(f.migrate(29,["SELECT json('fixture migration rollback')"]));assert.equal(await f.sql("SELECT count(*) n FROM sqlite_schema WHERE name='event_registration_places'").first('n'),0);
 await f.migrate(29);assert.deepEqual(await f.sql('SELECT * FROM registrations WHERE id=?',r).first(),before);assert.deepEqual(JSON.parse(await f.sql('SELECT draft FROM event_registration_parties WHERE registration_id=?',r).first('draft')),{days:['2030-11-01'],guests:[]});
 assert.equal(await f.sql("SELECT count(*) n FROM event_registration_places WHERE state='confirmed'").first('n'),1);assert.equal(await f.sql("SELECT count(*) n FROM sqlite_schema WHERE name LIKE '%_next'").first('n'),0);
},28));
void test('registration notification failure is retained without undoing confirmation or resending on replay',()=>local(async f=>{
 const {id,a,read,days}=await setup(f),s=await read(),op=randomUUID(),body={action:'save',revision:s.revision,operationId:op,draft:{days,guests:[]}};
 const response=await call(f,id,a,body,false,{'X-Fixture-Mail-Failure':'1'});assert.equal(response.status,200);await f.drain();
 assert.ok((await read()).own.places.every(p=>p.status==='confirmed'));assert.equal(await f.sql('SELECT state FROM event_registration_notifications WHERE operation_id=?',op).first('state'),'failed');
 assert.equal((await call(f,id,a,body)).status,409);assert.equal(await f.sql('SELECT count(*) n FROM event_registration_notifications WHERE operation_id=?',op).first('n'),1);
},29));
void test('MFA assurance is required for registration reads/writes and removal invalidates access',()=>local(async f=>{
 const {id,a,days}=await setup(f),factor=randomUUID();
 await f.sql('INSERT INTO auth_totp_factors(user_id,factor_id,secret_ciphertext,secret_nonce,key_id,last_step,recovery_set_id,enabled_at) VALUES (?,?,?,?,?,0,?,unixepoch()-600)',a.id,factor,'22'.repeat(36),'11'.repeat(12),'fixture',randomUUID()).run();
 assert.equal((await call(f,id,a)).status,401);
 await f.sql("INSERT INTO auth_session_mfa VALUES (?,?,0,?,'totp',unixepoch()-300,'password',unixepoch()-300)",a.digest,a.id,factor).run();
 const state=await(await call(f,id,a)).json();assert.equal(state.open,true);
 assert.equal((await call(f,id,a,{action:'save',revision:state.revision,operationId:randomUUID(),draft:{days,guests:[]}})).status,200);
 await f.sql('DELETE FROM auth_session_mfa WHERE user_id=?',a.id).run();assert.equal((await call(f,id,a)).status,401);
},29));
void test('real account deletion removes private guests and atomically promotes waiting groups',()=>local(async f=>{
 const {id,a,b,change,read,days}=await setup(f,2);
 assert.equal((await change(a,'save',{draft:{days,guests:[guest(days)]}})).status,200);assert.equal((await change(b,'save',{draft:{days,guests:[]}})).status,200);assert.ok((await read(b)).own.places.every(p=>p.status==='waitlisted'));
 await f.sql("INSERT INTO auth_recent_authentication(session_digest,user_id,auth_version,method,authenticated_at,expires_at) VALUES (?,?,0,'password',unixepoch(),unixepoch()+300)",a.digest,a.id).run();
 const deleted=await f.request('auth/lifecycle/delete',a,{confirm:'DELETE',acknowledged:true},{'X-CSRF-Token':a.csrf});assert.equal(deleted.status,200,await deleted.clone().text());
 assert.equal(await f.sql('SELECT count(*) n FROM users WHERE id=?',a.id).first('n'),0);assert.equal(await f.sql("SELECT count(*) n FROM event_registration_parties WHERE draft LIKE '%guest@example.test%'").first('n'),0);
 assert.ok((await read(b)).own.places.every(p=>p.status==='confirmed'));assert.equal(await f.sql("SELECT count(*) n FROM event_registration_places WHERE event_id=? AND state='confirmed'",id).first('n'),3);
},29));
void test('completed event deletion preserves anonymous history but releases occupied seats and public capacity',()=>local(async f=>{
 const {id,a,admin,read,change,days}=await setup(f,3);
 assert.equal((await change(a,'save',{draft:{days:[days[0]],guests:[guest([days[1],days[2]])]}})).status,200);
 await f.sql('UPDATE event_management SET starts_at=1,ends_at=2 WHERE event_id=?',id).run();const before=await read(admin,true),publicBefore=(await(await f.request('events/'+id)).json()).event.days;
 await f.sql("INSERT INTO auth_recent_authentication(session_digest,user_id,auth_version,method,authenticated_at,expires_at) VALUES (?,?,0,'password',unixepoch(),unixepoch()+300)",a.digest,a.id).run();
 const response=await f.request('auth/lifecycle/delete',a,{confirm:'DELETE',acknowledged:true},{'X-CSRF-Token':a.csrf});assert.equal(response.status,200,await response.clone().text());
 const after=await read(admin,true);assert.equal(before.total,2);assert.equal(after.total,0);assert.ok(after.days.every(d=>d.confirmed===0));
 assert.equal(await f.sql('SELECT total FROM anonymous_event_registrations WHERE event_id=?',id).first('total'),2);assert.equal(await f.sql('SELECT sum(total) n FROM anonymous_day_registrations WHERE event_id=?',id).first('n'),3);assert.deepEqual(after.participants,[]);assert.equal(after.crew.length,0);assert.equal(await f.sql('SELECT count(*) n FROM event_registration_parties').first('n'),0);
 const publicAfter=(await(await f.request('events/'+id)).json()).event.days;assert.deepEqual(publicAfter.map(d=>d.date),publicBefore.map(d=>d.date));assert.ok(publicAfter.every(d=>d.remaining===3));assert.ok(publicAfter.every((d,i)=>d.remaining>publicBefore[i].remaining));
},29));
void test('existing maintenance recovers unattempted notices and mutation limits leave places unchanged',()=>local(async f=>{
 const {id,a,read,days}=await setup(f),op=randomUUID();
 await f.sql("INSERT INTO event_registration_operations VALUES (?,?,NULL,'close',unixepoch(),0)",op,id).run();
 await f.sql('INSERT INTO event_registration_notifications(id,operation_id,user_id,event_id,created_at) VALUES (?,?,?,?,unixepoch())',randomUUID(),op,a.id,id).run();
 assert.equal((await f.fetch('http://127.0.0.1:5173/fixture-registration-maintenance')).status,200);await f.drain();assert.equal(await f.sql('SELECT state FROM event_registration_notifications WHERE operation_id=?',op).first('state'),'sent');
 for(let i=0;i<20;i++){await f.sql("INSERT INTO event_registration_operations VALUES (?,?,?,'save',unixepoch(),0)",randomUUID(),id,a.id).run();}
 const state=await read();const result=await call(f,id,a,{action:'save',revision:state.revision,operationId:randomUUID(),draft:{days,guests:[]}});assert.equal(result.status,409);assert.equal((await read()).own,null);
},29));
void test('D1 groups wait together, preserve confirmed places, promote first fitting group and lose cancelled queue position',()=>local(async f=>{
 const {a,b,c,read,change,days}=await setup(f);const g=guest(days);
 assert.equal((await change(a,'save',{draft:{days,guests:[g]}})).status,200);
 const bg=guest(days,'b@example.test');assert.equal((await change(b,'save',{draft:{days,guests:[bg]}})).status,200);
 assert.ok((await read(b)).own.places.every(p=>p.status==='waitlisted'));
 assert.equal((await change(c,'save',{draft:{days,guests:[]}})).status,200);assert.ok((await read(c)).own.places.every(p=>p.status==='confirmed'));
 assert.equal((await change(a,'save',{draft:{days,guests:[]}})).status,200);assert.ok((await read(b)).own.places.every(p=>p.status==='waitlisted'));
 assert.equal((await change(c,'cancel')).status,200);assert.ok((await read(b)).own.places.every(p=>p.status==='confirmed'));
 assert.equal((await read(a)).own.places.length,3);
},29));
void test('concurrent requests and replay cannot overbook or duplicate audit/notification effects',()=>local(async f=>{
 const {id,a,b,read,days}=await setup(f,1),s=await read();
 const body={action:'save',operationId:randomUUID(),revision:s.revision,draft:{days,guests:[]}};
 const result=await Promise.all([call(f,id,a,body),call(f,id,b,{...body,operationId:randomUUID()})]);assert.deepEqual(result.map(r=>r.status).sort((a,b)=>a-b),[200,409]);
 assert.equal(await f.sql("SELECT count(*) n FROM event_registration_places WHERE event_id=? AND state='confirmed'",id).first('n'),3);
 assert.equal((await call(f,id,a,body)).status,409);
 assert.equal(await f.sql("SELECT count(*) n FROM event_registration_operations WHERE event_id=? AND action='save'",id).first('n'),1);
 assert.equal(await f.sql('SELECT count(*) n FROM event_registration_notifications WHERE event_id=?',id).first('n'),1);
},29));
void test('closed, ended, stale/session-swapped, invalid input and duplicate guest emails fail without private disclosures',()=>local(async f=>{
 const {id,a,b,admin,read,change,days}=await setup(f);const g=guest(days);
 assert.equal((await change(a,'save',{draft:{days,guests:[g]}})).status,200);
 const duplicate=await change(b,'save',{draft:{days,guests:[guest(days,' GUEST@example.test ')]}});assert.equal(duplicate.status,400);assert.equal((await duplicate.text()).includes(a.id),false);
 for(const draft of [{days:[],guests:[]},{days:['2099-01-01'],guests:[]},{days,guests:[{...g,name:44}]},{days,guests:[{...g,days:null}]}]){assert.equal((await change(b,'save',{draft})).status,400);}
 const s=await read(b);assert.equal((await call(f,id,b,{action:'save',revision:s.revision,operationId:randomUUID(),owner:a.id,draft:{days,guests:[]}})).status,400);
 assert.equal((await call(f,id,b,undefined,false,{'X-LAN-Session-Proof':a.csrf})).status,409);
 assert.equal((await change(admin,'close',{},true)).status,200);assert.equal((await change(a,'cancel')).status,400);
 assert.equal((await change(admin,'open',{},true)).status,200);
 assert.equal((await change(admin,'capacity',{capacity:1},true)).status,400);
 await f.sql('UPDATE event_management SET starts_at=unixepoch()-86400,ends_at=unixepoch()-1 WHERE event_id=?',id).run();assert.equal((await change(a,'cancel')).status,400);assert.equal((await change(admin,'open',{},true)).status,409);
},29));
void test('audit failure rolls back registrations and promotions; private guests cascade on account registration removal',()=>local(async f=>{
 const {id,a,read,change,days}=await setup(f);await f.sql("CREATE TRIGGER fixture_fail_registration BEFORE INSERT ON event_registration_notifications BEGIN SELECT RAISE(ABORT,'fixture failure'); END").run();
 assert.equal((await change(a,'save',{draft:{days,guests:[guest(days)]}})).status,503);assert.equal((await read()).own,null);
 assert.equal(await f.sql('SELECT count(*) n FROM registrations WHERE event_id=?',id).first('n'),0);
 await f.sql('DROP TRIGGER fixture_fail_registration').run();assert.equal((await change(a,'save',{draft:{days,guests:[guest(days)]}})).status,200);
 const before=(await read()).revision;await f.sql('DELETE FROM registration_days WHERE event_id=?',id).run();await f.sql('DELETE FROM registrations WHERE event_id=?',id).run();
 assert.equal(await f.sql('SELECT count(*) n FROM event_registration_parties').first('n'),0);assert.equal(await f.sql('SELECT count(*) n FROM event_registration_places').first('n'),0);assert.ok((await read()).revision>before);
},29));

void test('a recreated account receives no reservation after deletion and joins behind existing waiting registrations',()=>local(async f=>{
 const {a,b,admin,read,change,days}=await setup(f,1);
 assert.equal((await change(a,'save',{draft:{days:[days[0]],guests:[]}})).status,200);
 assert.equal((await change(b,'save',{draft:{days:[days[0]],guests:[]}})).status,200);
 await f.sql("INSERT INTO auth_recent_authentication(session_digest,user_id,auth_version,method,authenticated_at,expires_at) VALUES (?,?,0,'password',unixepoch(),unixepoch()+300)",a.digest,a.id).run();
 const deletion=await f.request('auth/lifecycle/delete',a,{confirm:'DELETE',acknowledged:true},{'X-CSRF-Token':a.csrf});assert.equal(deletion.status,200,await deletion.clone().text());
 assert.equal((await read(b)).own.places[0].status,'confirmed');
 const recreated=await f.user();
 assert.equal((await read(recreated)).own,null);
 assert.equal((await change(recreated,'save',{draft:{days:[days[0]],guests:[]}})).status,200);
 assert.equal((await read(recreated)).own.places[0].status,'waitlisted');
 assert.equal((await change(b,'cancel')).status,200);
 assert.equal((await read(recreated)).own.places[0].status,'confirmed');
 assert.equal((await read(admin,true)).days[0].confirmed,1);
},29));


void test('full account deletion preserves historical totals and waitlist order with bounded D1 calls',t=>local(async f=>{
 const {id,a,b,c,days,change,read}=await setup(f,1),later=await f.user();
 assert.equal((await change(a,'save',{draft:{days:[days[0]],guests:[]}})).status,200);
 assert.equal((await change(b,'save',{draft:{days:[days[0]],guests:[guest([days[0]])]}})).status,200);
 assert.equal((await change(c,'save',{draft:{days:[days[0]],guests:[]}})).status,200);
 assert.equal((await change(later,'save',{draft:{days:[days[0]],guests:[]}})).status,200);
 const location=await f.sql('SELECT location_id FROM events WHERE id=?',id).first('location_id');
 const time=await f.sql('SELECT unixepoch() now').first('now');
 const histories=Array.from({length:30},(_,index)=>({
  event:randomUUID(),day:randomUUID(),registration:randomUUID(),guestId:randomUUID(),
  publication:['published','archived','cancelled','published','published'][index%5],
  cancelled:index%5===3,future:index%5===4,
 }));
 const historyStatements=[];
 for(const {event,day,registration,guestId,publication,cancelled,future} of histories){
  const starts=future?time+3600:1,ends=starts+600;
  historyStatements.push(
   f.sql("INSERT INTO events(id,location_id,slug,title,description,publication_status,created_at,updated_at) VALUES (?,?,?,'Fictional history','Local fixture',?,0,0)",event,location,event,publication),
   f.sql("INSERT INTO event_days(id,event_id,attendance_date,starts_at,ends_at,created_at,updated_at) VALUES (?,?,'2030-10-25',?,?,0,0)",day,event,starts,ends),
   f.sql("INSERT INTO event_management(event_id,starts_at,ends_at,venue,capacity,max_guests) VALUES (?,?,?,'{}',4,1)",event,starts,ends),
   f.sql('INSERT INTO registrations(id,user_id,event_id,status,registered_at,cancelled_at,created_at,updated_at) VALUES (?,?,?,?,0,?,0,0)',registration,a.id,event,cancelled?'cancelled':'registered',cancelled?0:null),
   f.sql('INSERT INTO registration_days VALUES (?,?,?,0)',registration,event,day),
   f.sql('INSERT INTO event_registration_parties VALUES (?,?)',registration,JSON.stringify({days:['2030-10-25'],guests:[{id:guestId,name:'Fictional Guest',email:'history@example.test',days:['2030-10-25']}]})),
  );
  if(!cancelled&&publication!=='cancelled'){
   historyStatements.push(f.sql("INSERT INTO event_registration_places VALUES (?,?,?,?,'confirmed',1),(?,?,?,?,'confirmed',1)",registration,event,day,a.id,registration,event,day,guestId));
  }
 }
 await f.db.batch(historyStatements);
 await f.sql("INSERT INTO auth_recent_authentication(session_digest,user_id,auth_version,method,authenticated_at,expires_at) VALUES (?,?,0,'password',unixepoch(),unixepoch()+300)",a.digest,a.id).run();
 const remove=()=>f.request('auth/lifecycle/delete',a,{confirm:'DELETE',acknowledged:true},{'X-CSRF-Token':a.csrf,'X-Fixture-Read-Profile':'1'});
 const places=async()=> (await f.sql('SELECT person_id,state,queue_sequence FROM event_registration_places WHERE event_id=? ORDER BY queue_sequence,person_id',id).all()).results;
 const before=await places();
 await f.sql("CREATE TRIGGER fixture_fail_account_delete BEFORE DELETE ON users BEGIN SELECT RAISE(ABORT,'fictional rollback'); END").run();
 assert.equal((await remove()).status,503);
 assert.deepEqual(await places(),before);
 assert.equal(await f.sql('SELECT count(*) n FROM anonymous_event_registrations').first('n'),0);
 assert.equal(await f.sql('SELECT count(*) n FROM registrations WHERE user_id=?',a.id).first('n'),31);
 assert.equal(await f.sql('SELECT status FROM users WHERE id=?',a.id).first('status'),'active');
 await f.sql('DROP TRIGGER fixture_fail_account_delete').run();
 const futureEvent=histories.find(h=>h.future).event;
 await f.sql(`CREATE TRIGGER fixture_reopen_registration AFTER INSERT ON account_lifecycle WHEN NEW.state='deleting'
  BEGIN UPDATE events SET registration_status='open' WHERE id='${futureEvent}'; END`).run();
 assert.equal((await remove()).status,503);
 assert.equal(await f.sql('SELECT registration_status FROM events WHERE id=?',futureEvent).first('registration_status'),'closed');
 assert.equal(await f.sql('SELECT count(*) n FROM registrations WHERE user_id=?',a.id).first('n'),31);
 assert.deepEqual(await places(),before);
 await f.sql('DROP TRIGGER fixture_reopen_registration').run();
 const response=await remove();
 assert.equal(response.status,200,await response.clone().text());
 assert.match(response.headers.get('Set-Cookie'),/Max-Age=0/i);
 const rows=(await f.sql('SELECT event_id,total FROM anonymous_event_registrations').all()).results;
 const perDay=(await f.sql('SELECT event_day_id,total FROM anonymous_day_registrations').all()).results;
 const completed=histories.filter(h=>!h.future&&!h.cancelled&&h.publication!=='cancelled');
 assert.deepEqual(new Map(rows.map(r=>[r.event_id,r.total])),new Map(completed.map(h=>[h.event,2])));
 assert.deepEqual(new Map(perDay.map(r=>[r.event_day_id,r.total])),new Map(completed.map(h=>[h.day,2])));
 assert.equal(await f.sql('SELECT count(*) n FROM users WHERE id=?',a.id).first('n'),0);
 assert.equal(await f.sql('SELECT count(*) n FROM registrations WHERE user_id=?',a.id).first('n'),0);
 assert.deepEqual(await places(),before.filter(p=>p.person_id!==a.id).map(p=>p.person_id===c.id?{...p,state:'confirmed'}:p));
 assert.ok((await read(b)).own.places.every(p=>p.status==='waitlisted'&&p.position===1));
 assert.equal((await read(later)).own.places[0].position,2);
 const calls=Number(response.headers.get('X-Fixture-D1-Calls'));
 const statements=Number(response.headers.get('X-Fixture-D1-Batch-Statements'));
 t.diagnostic('Full deletion request across 30 historical events and 1 open event: '+calls+' D1 calls, '+statements+' batched SQL statements');
 assert.ok(calls>0&&calls<=40,'The deletion request should leave at least ten calls of headroom under the D1 Free limit');
 assert.ok(statements>0&&statements<=65,'Historical deletion should use set-based writes');
},45));

void test('manager can change 40 places to 20 with existing registrations without changing the venue snapshot',()=>local(async f=>{
 const {id,a,b,admin,read,change,days}=await setup(f,40);
 assert.equal((await change(a,'save',{draft:{days,guests:[guest([days[1]])]}})).status,200);
 assert.equal((await change(b,'save',{draft:{days:[days[0]],guests:[]}})).status,200);
 const snapshot=await f.sql('SELECT venue,capacity,rental_cents FROM event_management WHERE event_id=?',id).first();
 const parties=(await f.sql('SELECT * FROM event_registration_parties ORDER BY registration_id').all()).results;
 const places=(await f.sql('SELECT * FROM event_registration_places ORDER BY registration_id,event_day_id,person_id').all()).results;
 const result=await change(admin,'capacity',{capacity:20},true);assert.equal(result.status,200,await result.clone().text());
 assert.deepEqual(await f.sql('SELECT venue,capacity,rental_cents FROM event_management WHERE event_id=?',id).first(),snapshot);
 assert.deepEqual((await f.sql('SELECT * FROM event_registration_parties ORDER BY registration_id').all()).results,parties);
 assert.deepEqual((await f.sql('SELECT * FROM event_registration_places ORDER BY registration_id,event_day_id,person_id').all()).results,places);
 assert.ok((await read(admin,true)).days.every(d=>d.capacity===20));
 const publicDays=(await(await f.request('events/'+id)).json()).event.days;assert.deepEqual(publicDays.map(d=>d.remaining),[18,18,19]);
 assert.equal(await f.sql('SELECT capacity FROM event_registration_control WHERE event_id=?',id).first('capacity'),20);
 const tooSmall=await change(admin,'capacity',{capacity:1},true);assert.equal(tooSmall.status,400);assert.match((await tooSmall.json()).error,/Resolve confirmed registrations/);
 assert.ok((await read(admin,true)).days.every(d=>d.capacity===20));
 await assert.rejects(f.sql('UPDATE event_management SET capacity=20 WHERE event_id=?',id).run(),/immutable/);
},31));


void test('0031 preserves existing rows and defaults; capacity changes promote waiters and retain atomic permission guards',()=>local(async f=>{
 const {id,a,b,admin,read,change,days}=await setup(f,1);
 assert.equal((await change(a,'save',{draft:{days,guests:[]}})).status,200);
 assert.equal((await change(b,'save',{draft:{days,guests:[]}})).status,200);
 assert.ok((await read(b)).own.places.every(p=>p.status==='waitlisted'));
 const before=(await f.sql('SELECT * FROM event_registration_control').all()).results;
 const grants=(await f.sql('SELECT * FROM role_permissions ORDER BY role_id,permission_id').all()).results;
 const pending=await change(admin,'capacity',{capacity:2},true);assert.equal(pending.status,503);assert.match((await pending.json()).error,/awaiting their database migration/);
 await assert.rejects(f.migrate(31,["SELECT json('Fictional migration rollback')"]));
 assert.equal(await f.sql("SELECT count(*) n FROM pragma_table_info('event_registration_control') WHERE name='capacity'").first('n'),0);
 await f.migrate(31);assert.deepEqual((await f.sql('SELECT event_id,sequence FROM event_registration_control').all()).results,before);
 assert.equal(await f.sql('SELECT capacity FROM event_registration_control WHERE event_id=?',id).first('capacity'),null);
 assert.deepEqual((await f.sql('SELECT * FROM role_permissions ORDER BY role_id,permission_id').all()).results,grants);
 const invalid=await change(admin,'capacity',{capacity:0},true);assert.equal(invalid.status,400);
 const denied=await change(admin,'capacity',{capacity:2},true,{'X-Fixture-Registration-Fence':'permission','X-Fixture-Actor':admin.id});assert.equal(denied.status,409);
 assert.equal(await f.sql('SELECT capacity FROM event_registration_control WHERE event_id=?',id).first('capacity'),null);
},30));

void test('increased operational capacity promotes existing waiters without duplicating notices on replay',()=>local(async f=>{
 const {id,a,b,admin,read,change,days}=await setup(f,1);
 assert.equal((await change(a,'save',{draft:{days,guests:[]}})).status,200);assert.equal((await change(b,'save',{draft:{days,guests:[]}})).status,200);
 const state=await read(admin,true),op=randomUUID(),command={action:'capacity',capacity:2,revision:state.revision,operationId:op};
 const response=await call(f,id,admin,command,true);assert.equal(response.status,200,await response.clone().text());assert.ok((await read(b)).own.places.every(p=>p.status==='confirmed'));
 assert.equal((await call(f,id,admin,command,true)).status,409);assert.equal(await f.sql('SELECT count(*) n FROM event_registration_notifications WHERE operation_id=?',op).first('n'),1);
 assert.equal(await f.sql('SELECT capacity FROM event_management WHERE event_id=?',id).first('capacity'),1);
},31));

void test('registration writes preserve unchanged rows and timestamps through saves, capacity, and cancellation',()=>local(async f=>{
 const {id,a,b,c,admin,days,change,read}=await setup(f,2),later=await f.user();
 const save=(member,selected)=>change(member,'save',{draft:{days:selected,guests:[]}});
 const registration=member=>f.sql('SELECT id,registered_at,created_at,status,cancelled_at FROM registrations WHERE event_id=? AND user_id=?',id,member.id).first();
 const selections=async member=>(await f.sql(`SELECT d.attendance_date AS day,s.selected_at AS selectedAt
  FROM registration_days s JOIN event_days d ON d.id=s.event_day_id JOIN registrations r ON r.id=s.registration_id
  WHERE r.event_id=? AND r.user_id=? ORDER BY d.attendance_date`,id,member.id).all()).results;
 const stamp=(member,day,time)=>f.sql(`UPDATE registration_days SET selected_at=? WHERE registration_id=(
  SELECT id FROM registrations WHERE user_id=? AND event_id=?) AND event_day_id=(
  SELECT id FROM event_days WHERE event_id=? AND attendance_date=?)`,time,member.id,id,id,day).run();
 assert.equal((await save(a,[days[0],days[1]])).status,200);
 const originalA=await registration(a);
 await stamp(a,days[0],11);await stamp(a,days[1],22);
 const unchanged=[{day:days[0],selectedAt:11},{day:days[1],selectedAt:22}];
 assert.equal((await save(b,[days[0],days[1]])).status,200);
 assert.deepEqual(await selections(a),unchanged);
 await stamp(b,days[0],33);await stamp(b,days[1],44);
 const originalB=await registration(b);
 // Fail any attempted write on A's existing rows, even if it would copy the same values.
 for(const [table,key,actions] of [
  ['registrations','id',['UPDATE']],
  ['event_registration_parties','registration_id',['UPDATE']],
  ['event_registration_places','registration_id',['INSERT','UPDATE','DELETE']],
  ['registration_days','registration_id',['INSERT','UPDATE','DELETE']],
 ]){
  for(const action of actions){
   const row=action==='INSERT'?'NEW':'OLD';
   await f.sql(`CREATE TRIGGER fixture_preserve_${table}_${action} BEFORE ${action} ON ${table}
    WHEN ${row}.${key}='${originalA.id}' BEGIN SELECT RAISE(ABORT,'unchanged row written'); END`).run();
  }
 }
 assert.equal((await save(a,[days[0],days[1]])).status,200);
 assert.equal((await save(c,[days[0],days[2]])).status,200);
 assert.equal((await read(c)).own.places.find(p=>p.day===days[0]).status,'waitlisted');
 await stamp(c,days[2],55);
 assert.equal((await change(admin,'capacity',{capacity:3},true)).status,200);
 assert.equal((await read(c)).own.places.find(p=>p.day===days[0]).status,'confirmed');
 const cDays=await selections(c);
 assert.equal(cDays[0].day,days[0]);assert.ok(cDays[0].selectedAt>55);
 assert.deepEqual(cDays[1],{day:days[2],selectedAt:55});
 assert.equal((await save(later,[days[0]])).status,200);
 assert.deepEqual(await selections(later),[]);
 assert.equal((await change(b,'cancel')).status,200);
 assert.deepEqual(await selections(b),[{day:days[0],selectedAt:33},{day:days[1],selectedAt:44}]);
 assert.equal((await registration(b)).status,'cancelled');
 assert.equal((await read(later)).own.places[0].status,'confirmed');
 assert.equal((await selections(later))[0].day,days[0]);
 assert.equal((await save(b,[days[1]])).status,200);
 assert.deepEqual(await registration(b),originalB);
 const reselected=await selections(b);
 assert.equal(reselected.length,1);assert.equal(reselected[0].day,days[1]);assert.ok(reselected[0].selectedAt>44);
 await stamp(later,days[0],66);
 assert.equal((await save(later,[days[0],days[2]])).status,200);
 assert.equal((await selections(later)).length,2);
 assert.equal((await save(later,[days[0]])).status,200);
 assert.deepEqual(await selections(later),[{day:days[0],selectedAt:66}]);
 assert.deepEqual(await selections(a),unchanged);
 assert.deepEqual(await selections(c),cDays);
},31));

void test('profile prefix reaches confirmed member cards without publishing private names or guest details',()=>local(async f=>{
 const {id,a,b,change,read,days}=await setup(f);await f.sql('INSERT INTO user_nicknames(user_id,nickname,created_at,updated_at) VALUES(?,?,0,0)',a.id,'Pixel Alice').run();
 assert.equal((await change(a,'save',{draft:{days:[days[0]],guests:[]}})).status,200);
 const headers={'X-LAN-Session-Proof':a.csrf,'X-CSRF-Token':a.csrf},response=await f.request('auth/profile',a,undefined,headers);assert.equal(response.status,200);const profile=await response.json();
 const updated=await f.request('auth/profile',a,{...profile.profile,revision:profile.revision,firstName:'Private Givenname',lastName:'Private Familyname',prefixId:profile.prefixes[6].id},headers);assert.equal(updated.status,200,await updated.clone().text());
 const other=await read(b);assert.equal(other.crew.find(p=>p.id===a.id).prefix,'LAN Legend');assert.equal(other.crew.find(p=>p.id===a.id).name,'Pixel Alice');assert.equal(JSON.stringify(other.crew).includes('Private Givenname'),false);assert.equal(JSON.stringify(other.crew).includes('Private Familyname'),false);
 const anonymous=await f.request('events/'+id);assert.equal(anonymous.status,200);assert.equal(JSON.stringify(await anonymous.json()).includes('Pixel Alice'),false);
}));

void test('crew counts unique confirmed members and anonymous guests per day, excluding cancelled and waiting places',()=>local(async f=>{
 const {a,b,c,read,change,days}=await setup(f,3),g=guest([days[1],days[2]],'private-count@example.test');
 assert.equal((await change(a,'save',{draft:{days,guests:[g]}})).status,200);assert.equal((await change(b,'save',{draft:{days:[days[0]],guests:[]}})).status,200);
 let data=await read(c);assert.deepEqual(data.crewCounts,{members:2,guests:1,total:3,days:[{date:days[0],members:2,guests:0,total:2},{date:days[1],members:1,guests:1,total:2},{date:days[2],members:1,guests:1,total:2}]});assert.equal(data.crew.length,2);
 for(const secret of [g.name,g.email,g.id]){assert.equal(JSON.stringify({crew:data.crew,counts:data.crewCounts}).includes(secret),false);}
 const waiting=guest([days[1]]);assert.equal((await change(c,'save',{draft:{days:[days[1]],guests:[waiting]}})).status,200);data=await read(b);assert.equal(data.days[1].waiting,2);assert.equal(data.crewCounts.total,3);assert.equal(data.crewCounts.guests,1);
 assert.equal((await change(a,'cancel')).status,200);data=await read(a);assert.equal(data.crewCounts.total,3);assert.equal(data.crewCounts.guests,1);assert.equal(data.crew.some(m=>m.id===a.id),false);assert.equal(JSON.stringify(data.crewCounts).includes(waiting.id),false);
 assert.equal((await change(c,'cancel')).status,200);data=await read(a);assert.equal(data.crewCounts.members,1);assert.equal(data.crewCounts.guests,0);assert.equal(data.crewCounts.total,1);
}));
