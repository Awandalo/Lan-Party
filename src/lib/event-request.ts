interface EventReply {
 ok:boolean;
 status:number;
 value:unknown;
}

export async function readEventReply(response:Response):Promise<EventReply>{
 const value:unknown=await response.json().catch((error:unknown)=>{
  if(!(error instanceof SyntaxError)){throw error;}
  return undefined;
 });
 return {ok:response.ok,status:response.status,value};
}

export async function requestEvent(path:string,proof:string,body?:object,signal?:AbortSignal){
 const timeout=AbortSignal.timeout(15_000);
 const response=await fetch(path,{
  method:body?'POST':'GET',
  credentials:'same-origin',
  redirect:'error',
  headers:{
   'X-LAN-Request':'1',
   'X-LAN-Session-Proof':proof,
   ...(body && {'Content-Type':'application/json','X-CSRF-Token':proof}),
  },
  ...(body && {body:JSON.stringify({...body,operationId:crypto.randomUUID()})}),
  signal:signal?AbortSignal.any([signal,timeout]):timeout,
 });
 return readEventReply(response);
}
