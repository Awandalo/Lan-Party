import {hasFields,isInteger} from './response-fields';
import {readEventReply} from './event-request';

export function isEventRevisionAcknowledgment(value:unknown):boolean{
 return hasFields(value,{revision:isInteger})&&Object.keys(value).length===1&&value.revision>=0;
}

export async function hasEventRevisionAcknowledgment(response:Response):Promise<boolean>{
 const {value}=await readEventReply(response);
 return isEventRevisionAcknowledgment(value);
}
