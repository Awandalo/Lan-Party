export type FieldCheck<T> = (value: unknown) => value is T;

export function isObject(value: unknown): value is object {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function hasFields<T extends object>(
  value: unknown,
  checks: { [K in keyof T]-?: FieldCheck<T[K]> },
): value is T {
  if (!isObject(value)) { return false; }
  for (const key in checks) {
    const field: unknown = Object.getOwnPropertyDescriptor(value, key)?.value;
    if (!checks[key](field)) { return false; }
  }
  return true;
}

export const isString = (value: unknown): value is string => typeof value === 'string';
export const isBoolean = (value: unknown): value is boolean => typeof value === 'boolean';
export const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
export const isInteger = (value: unknown): value is number => Number.isSafeInteger(value);
export const nullable = <T>(check: FieldCheck<T>) => (value: unknown): value is T | null => value === null || check(value);
export const optional = <T>(check: FieldCheck<T>) => (value: unknown): value is T | undefined => value === undefined || check(value);
export const arrayOf = <T>(check: FieldCheck<T>, max = Infinity) => (value: unknown): value is Array<T> =>
  Array.isArray(value) && value.length <= max && value.every(check);

export function responseError(value: unknown, fallback: string): string {
  return isObject(value) && 'error' in value && typeof value.error === 'string' ? value.error : fallback;
}
