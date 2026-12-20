import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {test} from 'node:test';

const require=createRequire(import.meta.url);
const {build}=createRequire(require.resolve('wrangler/package.json'))('esbuild');
const code=await build({stdin:{resolveDir:process.cwd(),contents:`
 export {indexRegistrationAttendance} from './src/lib/registration-allocation';
 export {registrationSnapshot,registrationProjection,effectiveRegisteredAttendance} from './worker/event-registration-data';
 export {reviewSnapshot} from './worker/event-review-data';
`},bundle:true,platform:'node',format:'esm',write:false});
const {indexRegistrationAttendance,registrationSnapshot,registrationProjection,effectiveRegisteredAttendance,reviewSnapshot}=
 await import('data:text/javascript;base64,'+Buffer.from(code.outputFiles[0].text).toString('base64'));

const eventDays=['2030-11-01','2030-11-02','2030-11-03'];
const [first,second,third]=eventDays;
const rows=(...sets)=>sets.map(results=>({results}));
const group=(owner,day,sequence,people=[owner])=>({owner,day,sequence,people});
const countAttendance=selected=>({members:selected.filter(p=>p.member).length,guests:selected.filter(p=>!p.member).length,total:selected.length});
function fixture(size){
 const guestCount=Math.floor(size/3),memberCount=size-guestCount;
 const registrations=[],places=[],corrections=[];
 for(let i=0;i<memberCount;i++){
  const owner='member-'+i,registrationId='registration-'+i,guestId='guest-'+i;
  const name='Fictional member '+i,memberDays=i%7===0?[second,third]:eventDays;
  const guests=i<guestCount?[{id:guestId,name:'Fictional guest '+i,email:'guest'+i+'@example.test',days:[first,third]}]:[];
  const active=i%17!==0;
  registrations.push({id:registrationId,user_id:owner,status:active?'registered':'cancelled',name,prefix:i%10===0?'Fixture prefix':null,draft:JSON.stringify({days:memberDays,guests})});
  if(active){
   for(const [d,day] of eventDays.entries()){
    const people=[...(memberDays.includes(day)?[owner]:[]),...guests.filter(g=>g.days.includes(day)).map(g=>g.id)];
    for(const personId of people){
     places.push({user_id:owner,day,person_id:personId,state:(i+d)%3===0?'waitlisted':'confirmed',queue_sequence:Math.floor(i/2)*3+(2-d)});
    }
   }
  }
  for(const personId of [owner,...guests.map(g=>g.id)]){
   corrections.push({registration_id:registrationId,user_id:owner,person_id:personId,
    removed_days:JSON.stringify(i%2===0?[first]:[]),added_days:JSON.stringify(i%4===0?[second]:[]),complimentary:i%3===0?1:0});
  }
 }
 places.sort((a,b)=>a.queue_sequence-b.queue_sequence||a.person_id.localeCompare(b.person_id));
 return {registrations,places,corrections,capacity:size,activeCorrections:corrections.filter(c=>registrations.find(r=>r.id===c.registration_id).status==='registered')};
}

function dbFor({registrations,places,corrections,activeCorrections,capacity}){
 return {
  prepare(){return {bind(){return this;},async first(){return {present:1};},async all(){return {results:activeCorrections};}};},
  async batch(statements){
   if(statements.length===4){
    return rows([{title:'Fictional LAN',publication_status:'published',registration_status:'open',revision:7,sequence:capacity*3,starts_at:10,ends_at:20,now:9,registrationCapacity:capacity,max_guests:2,anonymousTotal:2}],registrations,places,eventDays.map(day=>({day,anonymous:2})));
   }
   assert.equal(statements.length,6);
   return rows(corrections,registrations,[],[{excluded_people:1,added_people:2,deleted_accounts:1}],[{day:first,excluded:2,added:1}],[]);
  },
 };
}

// Keep a scan-based reference so the fixture compares results independently of the index.
function scanGroups(rows,count){
 const confirmed=[],waiting=[];
 for(const row of rows){
  const list=row.state==='confirmed'?confirmed:waiting;
  let group=list.find(g=>{count();return g.owner===row.user_id&&g.day===row.day&&g.sequence===row.queue_sequence;});
  if(!group){group={owner:row.user_id,day:row.day,sequence:row.queue_sequence,people:[]};list.push(group);}
  group.people.push(row.person_id);
 }
 return {confirmed,waiting};
}
function scanPlaces(state,owner){
 return [
  ...state.confirmed.flatMap(g=>g.owner===owner?g.people.map(personId=>({personId,day:g.day,status:'confirmed'})):[]),
  ...state.waiting.filter(g=>g.owner===owner).flatMap(g=>g.people.map(personId=>({personId,day:g.day,status:'waitlisted',
   position:state.waiting.filter(other=>other.day===g.day&&other.sequence<g.sequence).length+1}))),
 ];
}
function scanProjection({state,members},userId){
 const party=state.parties.find(p=>p.owner===userId);
 const crew=members.flatMap(member=>{
  const days=state.days.filter(day=>state.confirmed.some(g=>g.owner===member.id&&g.day===day&&g.people.includes(member.id)));
  return days.length?[{...member,days}]:[];
 });
 const participants=state.parties.flatMap(p=>p.active?[
  {id:p.owner,name:members.find(m=>m.id===p.owner)?.name??'Member',kind:'Member',owner:p.owner,places:scanPlaces(state,p.owner).filter(x=>x.personId===p.owner)},
  ...p.guests.map(g=>({id:g.id,name:g.name,kind:'Invited guest',owner:p.owner,places:scanPlaces(state,p.owner).filter(x=>x.personId===g.id)})),
 ]:[]);
 const days=state.days.map(date=>({date,confirmed:state.confirmed.filter(g=>g.day===date).reduce((n,g)=>n+g.people.length,0),
  waiting:state.waiting.filter(g=>g.day===date).reduce((n,g)=>n+g.people.length,0),capacity:state.capacity}));
 return {revision:7,open:true,ended:false,cancelled:false,maxGuests:2,startsAt:10,endsAt:20,days,
  own:party?{days:party.days,guests:party.guests,active:party.active,places:scanPlaces(state,userId)}:null,crew,participants,
  total:new Set(state.confirmed.flatMap(g=>g.people.map(person=>g.owner+':'+person))).size};
}
function scanEffective({state,members},corrections){
 const people=state.parties.flatMap(p=>p.active?[
  {id:p.owner,owner:p.owner,member:true},...p.guests.map(g=>({id:g.id,owner:p.owner,member:false})),
 ]:[]).map(person=>{
  const confirmed=state.days.filter(day=>state.confirmed.some(g=>g.owner===person.owner&&g.day===day&&g.people.includes(person.id)));
  const correction=corrections.find(c=>c.user_id===person.owner&&c.person_id===person.id);
  return {...person,days:effectiveDays(confirmed,correction)};
 });
 return {
  crew:members.flatMap(member=>{const days=people.find(p=>p.member&&p.id===member.id)?.days;return days?.length?[{...member,days}]:[];}),
  crewCounts:{...countAttendance(people.filter(p=>p.days.length)),days:eventDays.map(date=>({date,...countAttendance(people.filter(p=>p.days.includes(date)))}))},
 };
}
function effectiveDays(confirmed,correction){
 const removed=JSON.parse(correction?.removed_days??'[]'),added=JSON.parse(correction?.added_days??'[]');
 return eventDays.filter(day=>(confirmed.includes(day)&&!removed.includes(day))||added.includes(day));
}
function tracking(rows,key,onRead){
 return rows.map(row=>new Proxy(row,{get(target,field){
  if(field===key){onRead();}
  return target[field];
 }}));
}

void test('attendance matches the scan-based projection for 50 to 400 fictional people with bounded lookup growth',async t=>{
 for(const size of [50,100,200,400]){
  const data=fixture(size);
  let scanGrouping=0,indexGrouping=0,scanOwners=0,indexOwners=0,scanReviews=0,indexReviews=0;
  const originalGroups=scanGroups(data.places,()=>scanGrouping++);
  const snapshot=await registrationSnapshot(dbFor({...data,places:tracking(data.places,'user_id',()=>indexGrouping++)}),'fictional-event');
  assert.deepEqual({confirmed:snapshot.state.confirmed,waiting:snapshot.state.waiting},originalGroups);
  const measured=onRead=>({...snapshot,state:{...snapshot.state,
   confirmed:tracking(snapshot.state.confirmed,'owner',onRead),waiting:tracking(snapshot.state.waiting,'owner',onRead)}});
  const viewer='member-1';
  const expected=scanProjection(measured(()=>scanOwners++),viewer);
  const indexed=measured(()=>indexOwners++);
  const manager=registrationProjection(indexed,viewer,true);
  assert.deepEqual(manager,expected);
  const expectedEffective=scanEffective(measured(()=>scanOwners++),data.activeCorrections);
  const attendance=indexRegistrationAttendance(indexed.state);
  const member=registrationProjection(indexed,viewer,false,attendance);
  const {participants,total,...expectedMember}=expected;
  assert.deepEqual(member,expectedMember);
  const effective=await effectiveRegisteredAttendance(dbFor(data),'fictional-event',indexed,attendance);
  assert.deepEqual(effective,expectedEffective);
  assert.ok(!JSON.stringify(effective).includes('Fictional guest'));
  const oldCorrections=tracking(data.corrections,'registration_id',()=>scanReviews++);
  const expectedReview=participants.map(({id,owner,name,kind,places})=>{
   const registrationId=data.registrations.find(r=>r.user_id===owner).id;
   const correction=oldCorrections.find(r=>r.registration_id===registrationId&&r.person_id===id);
   const confirmed=places.filter(p=>p.status==='confirmed').map(p=>p.day);
   return {id,owner,name,kind,registrationId,confirmed,days:effectiveDays(confirmed,correction),complimentary:correction?.complimentary===1};
  });
  const review=await reviewSnapshot(dbFor({...data,corrections:tracking(data.corrections,'registration_id',()=>indexReviews++)}),'fictional-event',viewer);
  assert.deepEqual(review.people,expectedReview);
  assert.deepEqual(review.anonymousDays,[{date:first,total:1},{date:second,total:2},{date:third,total:2}]);
  assert.equal(review.anonymousPeople,3);
  assert.equal(total,manager.total);
  assert.equal(indexGrouping,data.places.length);
  assert.equal(indexOwners,2*(originalGroups.confirmed.length+originalGroups.waiting.length));
  assert.equal(indexReviews,data.corrections.length);
  assert.ok(indexOwners<scanOwners&&indexGrouping<scanGrouping&&indexReviews<scanReviews);
  t.diagnostic(size+' people — grouping lookups '+scanGrouping+' → '+indexGrouping+
   ', projection group owner reads '+scanOwners+' → '+indexOwners+
   ', review correction key reads '+scanReviews+' → '+indexReviews);
 }
});

void test('waiting positions count lower sequences by day and retain original placement order including ties',()=>{
 const state={
  confirmed:[group('member',third,10)],
  waiting:[group('member',first,6,['member','guest']),group('other',first,2),group('member',second,1),
   group('third',first,6),group('fourth',first,4),group('fifth',first,7)],
 };
 const index=indexRegistrationAttendance(state);
 assert.deepEqual(index.places('member'),[
  {personId:'member',day:third,status:'confirmed'},
  {personId:'member',day:first,status:'waitlisted',position:3},
  {personId:'guest',day:first,status:'waitlisted',position:3},
  {personId:'member',day:second,status:'waitlisted',position:1},
 ]);
 assert.equal(index.places('third')[0].position,3);
 assert.equal(index.places('fifth')[0].position,5);
 assert.deepEqual(index.places('absent'),[]);
});
