export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function fromHex(value: string, byteLength: number): Uint8Array | null {
  if (value.length !== byteLength * 2 || !/^[0-9a-f]+$/.test(value)) {return null;}
  const pairs = value.match(/../g);
  return pairs ? Uint8Array.from(pairs, (pair) => Number.parseInt(pair, 16)) : null;
}

export function requireHex(value: string, byteLength: number): Uint8Array {
  const bytes = fromHex(value, byteLength);
  if (!bytes) {throw new Error('Invalid hexadecimal encoding');}
  return bytes;
}
