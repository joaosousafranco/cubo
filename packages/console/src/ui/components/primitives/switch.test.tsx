import { render, screen } from '@testing-library/react';

import { Switch } from './switch';

describe('Switch', () => {
  it('draws its focus ring off the track, on a gap in the surface colour, so it shows when checked', () => {
    // Act
    render(<Switch aria-label="Finish on its own" defaultChecked />);

    // Assert
    const classes = screen
      .getByRole('switch', { name: 'Finish on its own' })
      .getAttribute('class')
      ?.split(' ');
    expect(
      [
        'focus-visible:ring-ring',
        'focus-visible:ring-offset-2',
        'focus-visible:ring-offset-background',
      ].map((name) => classes?.includes(name)),
    ).toEqual([true, true, true]);
  });
});
