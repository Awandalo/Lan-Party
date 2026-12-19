import {hasFields,isInteger} from './response-fields';

export async function hasEventRevisionAcknowledgment(response:Response):Promise<boolean>{
 const value:unknown=await response.json().catch((error:unknown)=>{
  if(!(error instanceof SyntaxError)){throw error;}
  return null;
 });
 return hasFields(value,{revision:isInteger})&&Object.keys(value).length===1&&value.revision>=0;
}
