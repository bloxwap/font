export function fmtBytes(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n) || n < 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
export const fmtNum = (n: number): string => Number(n).toLocaleString('en-US');
export function hex(u: number): string {
  if (!Number.isInteger(u) || u < 0 || u > 0x10ffff) return '';
  return `U+${u.toString(16).toUpperCase().padStart(4, '0')}`;
}
export const plural = (n: number, one: string, many = `${one}s`): string => `${fmtNum(n)} ${n === 1 ? one : many}`;
