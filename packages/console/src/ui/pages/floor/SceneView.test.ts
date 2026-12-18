import { clampZoom, scrollAround, wheelFactor } from './SceneView';

describe('SceneView', () => {
  it.each([
    [0.1, 0.5],
    [1.2345, 1.23],
    [9, 4],
  ])('keeps the zoom %d within half and four times the size, in whole percents', (zoom, kept) => {
    // Act
    const result = clampZoom(zoom);

    // Assert
    expect(result).toBe(kept);
  });

  it('zooms in when the wheel turns up and out when it turns down', () => {
    // Act
    const factors = [wheelFactor(-100), wheelFactor(0), wheelFactor(100)];

    // Assert
    expect(factors.map((factor) => Math.round(factor * 1000) / 1000)).toEqual([1.133, 1, 0.882]);
  });

  it('scrolls so the point under the pointer stays there, never before the start', () => {
    // Act
    const scrolls = [scrollAround(100, 50, 2), scrollAround(0, 50, 0.5)];

    // Assert
    expect(scrolls).toEqual([250, 0]);
  });
});
