import type {JsonObject} from '../../../src/lib/json-value';

function isParsedJsonObject(value:unknown):value is JsonObject {
  return value!==null&&typeof value==='object'&&!Array.isArray(value);
}

export function fixtureBody(body?: RequestInit['body']): JsonObject {
  const parsed:unknown=JSON.parse(String(body??'{}'));
  if(!isParsedJsonObject(parsed)){throw Error('Expected a fictional JSON object');}
  return parsed;
}

export function fixtureString(value:unknown,field:string):string {
  if(typeof value!=='string'){throw Error('Expected a fictional string for '+field);}
  return value;
}

export function fixtureNumber(value:unknown,field:string):number {
  if(typeof value!=='number'){throw Error('Expected a fictional number for '+field);}
  return value;
}

export function fixtureValue<T>(value:T | null | undefined,field:string):T {
  if(value===null||value===undefined){throw Error('Missing fictional '+field);}
  return value;
}
