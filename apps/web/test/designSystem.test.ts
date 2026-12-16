import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const theme = readFileSync(new URL('../../../packages/tokens/src/web.css', import.meta.url), 'utf8');
const colors = new Map(Array.from(theme.matchAll(/--([\w-]+):\s*#([a-f\d]{3,6});/gi), ([, name, hex]) => [name, hex]));

function luminance(hex: string) {
  const value = hex.length === 3 ? hex.split('').map(c => c + c).join('') : hex;
  const [r, g, b] = [0, 2, 4].map(i => {
    const channel = parseInt(value.slice(i, i + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function check(first: string, second: string, minimum: number) {
  const a = luminance(colors.get(first)!);
  const b = luminance(colors.get(second)!);
  const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  assert.ok(ratio >= minimum, first + ' on ' + second + ' only has ' + ratio.toFixed(2) + ':1 contrast');
}

test('web palette keeps normal text at AA contrast and focus rings visible', () => {
  for (const background of ['white', 'paper', 'soft']) {
    for (const foreground of ['ink', 'muted', 'green', 'danger', 'warning']) check(foreground, background, 4.5);
    check('focus', background, 3);
  }
  check('white', 'green-hover', 4.5);
  check('white', 'forest', 4.5);
  check('lime', 'forest', 4.5);
});
