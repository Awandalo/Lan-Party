import type {JsonObject, JsonValue} from '../src/lib/json-value';

export function isJsonObject(value: JsonValue): value is JsonObject {
 return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isJsonValue(value: unknown): value is JsonValue {
 const pending: Array<unknown> = [value];
 while (pending.length) {
  const next = pending.pop();
  if (next === null || typeof next === 'string' || typeof next === 'number' || typeof next === 'boolean') {continue;}
  if (typeof next !== 'object' || next === null) {return false;}
  const entries: Array<unknown> = Object.values(next);
  for (const entry of entries) {pending.push(entry);}
 }
 return true;
}

export function parseJsonValue(text: string): JsonValue {
 const value: unknown = JSON.parse(text);
 if (!isJsonValue(value)) {throw new Error('Invalid JSON value');}
 return value;
}

export function parseStringArray(text: string): Array<string> {
 const value = parseJsonValue(text);
 if (!Array.isArray(value) || !value.every((item): item is string => typeof item === 'string')) {
  throw new Error('Expected a JSON array of strings');
 }
 return value;
}

function isRequestBytes(value: unknown): value is Uint8Array {
 return ArrayBuffer.isView(value) && Object.prototype.toString.call(value) === '[object Uint8Array]';
}

export function requestBytes(value: unknown): Uint8Array {
 if (!isRequestBytes(value)) {
  throw new Error('Invalid request byte stream');
 }
 return value;
}
