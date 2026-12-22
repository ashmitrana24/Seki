/** Repeatable "random" number from 0 to 1, so patterns look the same on every visit. */
export function hash(a: number, b = 0) {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
