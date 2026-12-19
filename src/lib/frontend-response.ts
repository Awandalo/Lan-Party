export async function readFrontendResponse(response: Response): Promise<object> {
  const value: unknown = await response.json();
  return frontendRecord(value);
}

export function frontendRecord(value: unknown): object {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Invalid response');
  }
  return value;
}

type DecodedField={value:unknown};

function readField(value: object, key: string): DecodedField {
  return {value:Object.getOwnPropertyDescriptor(value, key)?.value};
}

export const responseField=(value:object,key:string)=>readField(value,key).value;

export function responseText(value: object, key: string) {
  const field = responseField(value, key);
  return typeof field === 'string' ? field : undefined;
}

export function responseNumber(value: object, key: string) {
  const field = responseField(value, key);
  return typeof field === 'number' ? field : undefined;
}

export function responseFlag(value: object, key: string) {
  const field = responseField(value, key);
  return typeof field === 'boolean' ? field : undefined;
}

export async function readAuthReply(response: Response) {
  const value = await readFrontendResponse(response);
  const account = responseField(value, 'account');
  return {
    userId: account && typeof account === 'object' ? responseText(account, 'userId') : undefined,
    available: responseFlag(value, 'available'),
    deletionAvailable: responseFlag(value, 'deletionAvailable'),
    emailVerified: responseFlag(value, 'emailVerified'),
    mfa: responseFlag(value, 'mfa'),
    password: responseFlag(value, 'password'),
    ready: responseFlag(value, 'ready'),
    code: responseText(value, 'code'),
    csrfToken: responseText(value, 'csrfToken'),
    error: responseText(value, 'error'),
    message: responseText(value, 'message'),
    next: responseText(value, 'next'),
    notification: responseText(value, 'notification'),
    origin: responseText(value, 'origin'),
    siteKey: responseText(value, 'siteKey'),
  };
}

export function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

export function responseArray(value: unknown): Array<unknown> {
  if (!Array.isArray(value)) {throw new Error('Invalid response list');}
  return value;
}

export function responseStrings(value: unknown): Array<string> {
  const items=responseArray(value);
  if (!items.every((item): item is string => typeof item === 'string')) {
    throw new Error('Invalid response list');
  }
  return items;
}
