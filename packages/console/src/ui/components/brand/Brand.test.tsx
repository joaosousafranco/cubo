import { render } from '@testing-library/react';

import { CuboMark } from './CuboMark';
import { CuboWordmark } from './CuboWordmark';

describe('Cubo brand', () => {
  it('draws the mark as the cube’s three faces around a hub, hidden from screen readers', () => {
    // Arrange
    const { container } = render(<CuboMark className="size-7" />);

    // Act
    const mark = container.querySelector('svg');

    // Assert
    expect({
      hidden: mark?.getAttribute('aria-hidden'),
      size: mark?.getAttribute('class'),
      faces: Array.from(container.querySelectorAll('path[fill^="var(--cubo"]')).map((face) =>
        face.getAttribute('fill'),
      ),
      hub: container.querySelector('circle[fill="var(--cubo-hub)"]') !== null,
    }).toEqual({
      hidden: 'true',
      size: 'size-7',
      faces: ['var(--cubo-top)', 'var(--cubo-side)', 'var(--cubo-shade)'],
      hub: true,
    });
  });

  it('draws the wordmark in the text colour, hidden from screen readers', () => {
    // Arrange
    const { container } = render(<CuboWordmark className="h-5" />);

    // Act
    const word = container.querySelector('svg');

    // Assert
    expect({
      hidden: word?.getAttribute('aria-hidden'),
      size: word?.getAttribute('class'),
      ink: container.querySelector('g')?.getAttribute('stroke'),
    }).toEqual({ hidden: 'true', size: 'h-5', ink: 'currentColor' });
  });
});
