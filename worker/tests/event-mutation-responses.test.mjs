import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {test} from 'node:test';

const require=createRequire(import.meta.url);
const {build}=createRequire(require.resolve('wrangler/package.json'))('esbuild');
const bundle=await build({
 stdin:{
  resolveDir:process.cwd(),
  contents:`
   export {registrationRequest} from './src/lib/event-registration-api';
   export {eventReviewRequest} from './src/lib/event-review';
  `,
 },
 bundle:true,platform:'node',format:'esm',write:false,
});
const {registrationRequest,eventReviewRequest}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));

const id='fictional-event',proof='fictional-session',day='2030-11-01';
const cases=[
 {
  label:'registration',
  save:()=>registrationRequest(id,proof,false,{action:'save',revision:4,draft:{days:[day],guests:[]}}),
  read:()=>registrationRequest(id,proof),
  model:{
   revision:5,open:true,ended:false,cancelled:false,maxGuests:2,startsAt:1,endsAt:2,
   days:[{date:day,confirmed:1,waiting:0,capacity:10}],own:{days:[day],guests:[],active:true,places:[]},crew:[],
  },
  saveError:'Registration change could not be confirmed. Reload before trying again.',
  readError:'Invalid registration response',
 },
 {
  label:'attendance review',
  save:()=>eventReviewRequest(id,proof,{action:'attendance',revision:4,registrationId:'fixture-registration',personId:'fixture-member',reason:'Fictional correction',days:[]}),
  read:()=>eventReviewRequest(id,proof),
  model:{
   revision:5,ended:true,open:false,canFinance:false,rentalCents:1000,days:[day],
   people:[{registrationId:'fixture-registration',owner:'fixture-member',id:'fixture-member',name:'Fictional Member',kind:'Member',confirmed:[day],days:[]}],
   anonymousDays:[],anonymousPeople:0,deletedAccounts:0,activity:[],
  },
  saveError:'Attendance review change could not be confirmed. Reload before trying again.',
  readError:'Invalid attendance review response',
 },
];

for(const endpoint of cases){
 void test(endpoint.label+' saves with a revision acknowledgment and reloads the full read model',async t=>{
  const methods=[];
  t.mock.method(globalThis,'fetch',async (_url,options)=>{
   methods.push(options.method);
   return Response.json(options.method==='POST'?{revision:5}:endpoint.model);
  });
  assert.equal(await endpoint.save(),undefined);
  assert.deepEqual(await endpoint.read(),endpoint.model);
  assert.deepEqual(methods,['POST','GET']);
 });

 void test(endpoint.label+' rejects malformed write acknowledgments without retrying',async t=>{
  const responses=[
   Response.json(null),Response.json([]),Response.json({}),Response.json({revision:'5'}),
   Response.json({revision:-1}),Response.json({revision:5.5}),Response.json({revision:Number.MAX_SAFE_INTEGER+1}),
   Response.json(endpoint.model),new Response('{'),new Response(null,{status:204}),
  ];
  const expectedRequests=responses.length;
  const fetchMock=t.mock.method(globalThis,'fetch',async ()=>responses.shift());
  for(let i=0;i<expectedRequests;i++){await assert.rejects(endpoint.save(),{message:endpoint.saveError});}
  assert.equal(fetchMock.mock.callCount(),expectedRequests);
 });

 void test(endpoint.label+' does not accept a revision-only reply as a read model',async t=>{
  t.mock.method(globalThis,'fetch',async ()=>Response.json({revision:5}));
  await assert.rejects(endpoint.read(),{message:endpoint.readError});
 });
}
