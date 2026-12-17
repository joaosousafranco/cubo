import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { SUGGESTED } from './SuggestedStyle';

const css = readFileSync(join(process.cwd(), 'src', 'web', 'ui', 'styles', 'global.css'), 'utf8');
const pulse = /\.suggest-pulse::after\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
const keyframes = /@keyframes suggest-pulse\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';

/*
 * A suggested place can sit in a row that clips what overflows it (the side pane's sections are as tall as their row,
 * which scrolls), so its ring and its pulse are drawn inside it, never around it.
 */
describe('SUGGESTED', () => {
  it('draws its still ring inside the place, so a row that clips does not cut it', () => {
    // Arrange
    const classes = SUGGESTED.split(' ');

    // Act
    const ring = classes.filter((name) => name.startsWith('ring'));

    // Assert
    expect(ring).toEqual(['ring-2', 'ring-inset', 'ring-primary/50']);
  });

  it('pulses inside the place: the pulse neither sits outside its box nor grows past it', () => {
    // Arrange
    const sizes = [...keyframes.matchAll(/scale\(([\d.]+)\)/g)].map((match) => Number(match[1]));

    // Act
    const inside = {
      inset: /inset:\s*0;/.test(pulse),
      drawnInward: /box-shadow:\s*inset\b/.test(keyframes),
      growsPast: sizes.some((size) => size > 1),
    };

    // Assert
    expect(inside).toEqual({ inset: true, drawnInward: true, growsPast: false });
  });
});
