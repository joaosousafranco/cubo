import { screen } from '@testing-library/react';

import { renderWithOffice } from '../../../test/renderWithOffice';
import { useSnapshot } from './OfficeHooks';

function FloorCount() {
  return <p>{useSnapshot().floors.length}</p>;
}

describe('OfficeHooks', () => {
  afterEach(() => vi.clearAllMocks());

  describe('Render', () => {
    it('reads the floors of the loaded office', () => {
      // Act
      renderWithOffice(<FloorCount />);

      // Assert
      expect(screen.getByText('1')).toBeInTheDocument();
    });
  });

  describe('Error handling', () => {
    it('refuses to render before the office is loaded', () => {
      // Arrange
      const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});

      // Act
      const rendering = () => renderWithOffice(<FloorCount />, { snapshot: null });

      // Assert
      expect(rendering).toThrow('useSnapshot needs the office to be loaded.');
      quiet.mockRestore();
    });
  });
});
