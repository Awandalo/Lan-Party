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
   export {eventReviewRequest,EventReviewRequestError} from './src/lib/event-review';
   export {financeRequest,FinanceRequestError} from './src/lib/event-finance';
  `,
 },
 bundle:true,platform:'node',format:'esm',write:false,
});
const {registrationRequest,eventReviewRequest,EventReviewRequestError,financeRequest,FinanceRequestError}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));

const id='fictional event/part',proof='fictional-session-proof';
const cases=[
 {path:'/api/event-registration/fictional%20event%2Fpart',request:(body,signal)=>registrationRequest(id,proof,false,body,signal),error:Error},
 {path:'/api/event-review/fictional%20event%2Fpart',request:(body,signal)=>eventReviewRequest(id,proof,body,signal),error:EventReviewRequestError},
 {path:'/api/event-finance/fictional%20event%2Fpart/manage',request:(body,signal)=>financeRequest(id,proof,true,body,signal),error:FinanceRequestError},
];

void test('all three event clients send the expected headers and mint a fresh operation ID for each write',async t=>{
 const fetchMock=t.mock.method(globalThis,'fetch',async ()=>Response.json({error:'Fictional conflict'},{status:409}));
 const operationIds=new Set();
 const command={action:'fixture',revision:4,operationId:'caller-value'};
 for(const [index,endpoint] of cases.entries()){
  await assert.rejects(endpoint.request(),/Fictional conflict/);
  await assert.rejects(endpoint.request(command),/Fictional conflict/);
  const [read,write]=fetchMock.mock.calls.slice(index*2,index*2+2).map(call=>{
   const [path,options]=call.arguments;
   assert.equal(path,endpoint.path);
   assert.equal(options.credentials,'same-origin');
   assert.equal(options.redirect,'error');
   assert.equal(options.headers['X-LAN-Request'],'1');
   assert.equal(options.headers['X-LAN-Session-Proof'],proof);
   return options;
  });
  assert.equal(read.method,'GET');
  assert.equal(read.body,undefined);
  assert.equal(read.headers['X-CSRF-Token'],undefined);
  assert.equal(read.headers['Content-Type'],undefined);
  assert.equal(write.method,'POST');
  assert.equal(write.headers['X-CSRF-Token'],proof);
  assert.equal(write.headers['Content-Type'],'application/json');
  const {operationId,...payload}=JSON.parse(write.body);
  assert.match(operationId,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i);
  assert.deepEqual(payload,{action:'fixture',revision:4});
  operationIds.add(operationId);
 }
 assert.equal(operationIds.size,cases.length);
 assert.equal(command.operationId,'caller-value');
 assert.equal(fetchMock.mock.callCount(),cases.length*2);
});

function pendingFetch(_url,{signal}){
 return new Promise((_resolve,reject)=>{
  if(signal.aborted){reject(signal.reason);return;}
  signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
 });
}

void test('caller cancellation propagates before and during a request without retrying',async t=>{
 const fetchMock=t.mock.method(globalThis,'fetch',pendingFetch);
 for(const endpoint of cases){
  const controller=new AbortController();
  const reason=new DOMException('Fictional cancellation','AbortError');
  const inFlight=endpoint.request(undefined,controller.signal);
  controller.abort(reason);
  await assert.rejects(inFlight,error=>error===reason);
  await assert.rejects(endpoint.request(undefined,controller.signal),error=>error===reason);
 }
 assert.equal(fetchMock.mock.callCount(),cases.length*2);
});

void test('the 15-second deadline aborts requests with or without a caller signal',async t=>{
 const deadlines=[];
 t.mock.method(AbortSignal,'timeout',ms=>{
  assert.equal(ms,15_000);
  const controller=new AbortController();
  deadlines.push(controller);
  return controller.signal;
 });
 const fetchMock=t.mock.method(globalThis,'fetch',pendingFetch);
 for(const endpoint of cases){
  const caller=new AbortController();
  for(const signal of [undefined,caller.signal]){
   const inFlight=endpoint.request(undefined,signal);
   const reason=new DOMException('Fictional deadline','TimeoutError');
   deadlines.at(-1).abort(reason);
   await assert.rejects(inFlight,error=>error===reason);
  }
  assert.equal(caller.signal.aborted,false);
 }
 assert.equal(fetchMock.mock.callCount(),cases.length*2);
});

void test('HTTP failures preserve endpoint error classes, status, and messages',async t=>{
 t.mock.method(globalThis,'fetch',async ()=>Response.json({error:'Fictional conflict'},{status:409}));
 for(const endpoint of cases){
  await assert.rejects(endpoint.request(),error=>{
   assert.ok(error instanceof Error);
   assert.equal(error.constructor,endpoint.error);
   assert.equal(error.message,'Fictional conflict');
   assert.equal(error.status,endpoint.error===Error?undefined:409);
   return true;
  });
 }
});

void test('finance keeps manager, member, preview, send and acknowledgment contracts distinct',async t=>{
 const manager={finalized:true,rentalCents:1000,participantDays:2,dailyRateCents:500,bills:[]};
 const member={finalized:true,bill:null};
 const preview={revision:4,previewToken:'fictional-token',missingInstructions:false,recipients:[]};
 const sent={revision:5,remaining:0,stopped:false};
 const bodies=[manager,member,preview,sent,{revision:6},sent,preview];
 t.mock.method(globalThis,'fetch',async ()=>Response.json(bodies.shift()));
 assert.deepEqual(await financeRequest(id,proof,true),manager);
 assert.deepEqual(await financeRequest(id,proof,false),member);
 assert.deepEqual(await financeRequest(id,proof,true,{action:'payment-info-preview'}),preview);
 assert.deepEqual(await financeRequest(id,proof,true,{action:'send-payment-info'}),sent);
 assert.equal(await financeRequest(id,proof,true,{action:'payment'}),undefined);
 await assert.rejects(financeRequest(id,proof,true,{action:'payment-info-preview'}),{message:'Invalid finance response',status:200});
 await assert.rejects(financeRequest(id,proof,true,{action:'send-payment-info'}),{message:'Invalid finance response',status:200});
});

void test('non-JSON finance acknowledgments fail and non-JSON HTTP errors use the endpoint fallback',async t=>{
 const replies=[new Response('{'),new Response('Unavailable',{status:503})];
 t.mock.method(globalThis,'fetch',async ()=>replies.shift());
 await assert.rejects(financeRequest(id,proof,true,{action:'payment'}),{message:'Invalid finance response',status:200});
 await assert.rejects(financeRequest(id,proof,true),{message:'Finance could not be loaded',status:503});
});
