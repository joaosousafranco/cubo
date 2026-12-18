import { screen } from '@testing-library/react';

import { renderWithOffice } from '../../../test/renderWithOffice';
import { PageHeader } from './PageHeader';

describe('PageHeader', () => {
  it('explains the page behind an info icon when it has something to say', async () => {
    // Arrange
    const { user } = renderWithOffice(
      <PageHeader title="Tasks" subtitle="Everything." about="Every task on this floor." />,
    );

    // Act
    await user.click(screen.getByRole('button', { name: 'About Tasks' }));

    // Assert
    expect(await screen.findByText('Every task on this floor.')).toBeInTheDocument();
  });

  it('shows no info icon without an explanation', () => {
    // Act
    renderWithOffice(<PageHeader title="Tasks" />);

    // Assert
    expect(screen.queryByRole('button')).toBeNull();
  });
});
