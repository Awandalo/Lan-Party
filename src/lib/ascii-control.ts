export function hasAsciiControl(value: string, allowLineWhitespace = false): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code === 127 || (code < 32 && (!allowLineWhitespace || (code !== 9 && code !== 10 && code !== 13)))) {
      return true;
    }
  }
  return false;
}
