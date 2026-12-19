export interface MfaStatus {enabled:boolean;enrollmentAvailable:boolean}
export async function readMfaStatus(signal:AbortSignal):Promise<MfaStatus>{
  const response=await fetch('/api/auth/mfa/status',{credentials:'same-origin',redirect:'error',headers:{'X-LAN-Request':'1'},signal});
  if(!response.ok){throw Error('MFA status unavailable');}
  const body:unknown=await response.json();
  if(!body||typeof body!=='object'||!('enabled'in body)||typeof body.enabled!=='boolean'||!('enrollmentAvailable'in body)||typeof body.enrollmentAvailable!=='boolean'){throw Error('MFA status unavailable');}
  return {enabled:body.enabled,enrollmentAvailable:body.enrollmentAvailable};
}
