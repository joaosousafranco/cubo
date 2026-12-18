import { render } from '@testing-library/react';

import { useDock } from './DockControl';

function Reader() {
  useDock();
  return null;
}

describe('useDock', () => {
  it('needs a DockProvider around it', () => {
    // Arrange
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    // Act
    const rendering = () => render(<Reader />);

    // Assert
    expect(rendering).toThrow('useDock needs a DockProvider');
  });
});
