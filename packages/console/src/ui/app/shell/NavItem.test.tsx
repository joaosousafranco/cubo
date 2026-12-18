import { screen, within } from '@testing-library/react';
import { Inbox } from 'lucide-react';

import { renderWithOffice } from '../../../../test/renderWithOffice';
import { NavItem } from './NavItem';

describe('NavItem', () => {
  it('shows a count badge only when there is one to show', () => {
    // Act
    renderWithOffice(
      <>
        <NavItem to="/review" icon={Inbox} label="Review" badge={3} />
        <NavItem to="/files" icon={Inbox} label="Files" badge={0} />
      </>,
    );

    // Assert
    expect({
      review: within(screen.getByRole('link', { name: 'Review' })).getByText('3').textContent,
      files: within(screen.getByRole('link', { name: 'Files' })).queryByText('0'),
    }).toEqual({ review: '3', files: null });
  });
});
