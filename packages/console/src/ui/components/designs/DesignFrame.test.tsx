import { screen } from '@testing-library/react';

import { renderWithOffice } from '../../../../test/renderWithOffice';
import { DesignFrame } from './DesignFrame';

/** Lays every element out at this size while the test runs: jsdom has no layout of its own. */
function laidOut(width: number, height: number) {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(height);
}

const box = () => screen.getByTitle('Cart').parentElement!;

describe('DesignFrame', () => {
  afterEach(() => vi.restoreAllMocks());

  it('says the page is loading until its HTML comes', () => {
    // Act
    renderWithOffice(<DesignFrame html={undefined} title="Cart" width={1280} />);

    // Assert
    expect(screen.getByText('Loading the page…')).toBeInTheDocument();
  });

  it.each([
    [
      'a screen, shrunk to the width and as tall as the space',
      640,
      400,
      undefined,
      ['640px', '400px', '800px', 'scale(0.5)'],
    ],
    [
      'a screen never grown past its size',
      2000,
      0,
      undefined,
      ['1280px', '800px', '800px', 'scale(1)'],
    ],
    [
      'a slide, keeping its shape within the space',
      1280,
      360,
      720,
      ['640px', '360px', '720px', 'scale(0.5)'],
    ],
    [
      'a slide grown to the width when the height is unknown',
      2560,
      0,
      720,
      ['2560px', '1440px', '720px', 'scale(2)'],
    ],
  ])('lays out %s', (_, width, height, slide, sizes) => {
    // Arrange
    laidOut(width, height);

    // Act
    renderWithOffice(<DesignFrame html="<p>Cart</p>" title="Cart" width={1280} height={slide} />);

    // Assert
    const page = screen.getByTitle('Cart');
    expect([
      box().style.width,
      box().style.height,
      page.style.height,
      page.style.transform,
    ]).toEqual(sizes);
  });
});
