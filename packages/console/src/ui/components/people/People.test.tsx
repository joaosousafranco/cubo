import { render, screen } from '@testing-library/react';

import i18n from '../../i18n/i18n';
import { Avatar } from './Avatar';
import { StatusBadge } from './StatusBadge';

describe('Avatar', () => {
  it.each([
    [0, undefined],
    [1, 'glasses'],
    [2, 'headset'],
    [3, 'earring'],
  ])('draws accessory %i', (accessory, expected) => {
    // Act
    const { container } = render(
      <Avatar name="Ada" look={{ skin: 7, hair: 9, hairStyle: 4, shirt: 1, accessory }} />,
    );

    // Assert
    expect({
      label: screen.getByRole('img', { name: 'Ada' }).getAttribute('width'),
      accessory: container.querySelector('[data-accessory]')?.getAttribute('data-accessory'),
    }).toEqual({ label: '40', accessory: expected });
  });

  it.each([
    [5, true],
    [11, true],
    [0, false],
  ])('draws a beard with hair style %i: %s', (hairStyle, bearded) => {
    // Act
    const { container } = render(
      <Avatar name="Fred" look={{ skin: 0, hair: 5, hairStyle, shirt: 1, accessory: 0 }} />,
    );

    // Assert
    expect(container.querySelector('[data-hair="beard"]') !== null).toBe(bearded);
  });
});

describe('StatusBadge', () => {
  beforeAll(() => i18n.changeLanguage('en'));

  it('names the state', () => {
    // Act
    render(<StatusBadge status="needsYou" />);

    // Assert
    expect(screen.getByText('Needs you')).toBeInTheDocument();
  });

  it('says work ready for review in English and Portuguese, and closed work by its ending', async () => {
    // Act
    const { unmount } = render(<StatusBadge status="readyForReview" />);
    const english = screen.getByText('Ready for review');
    const kept = render(<StatusBadge status="ending.kept" />);
    const ending = screen.getByText('Kept as branch');
    unmount();
    kept.unmount();
    await i18n.changeLanguage('pt-PT');
    render(<StatusBadge status="readyForReview" />);
    const portuguese = screen.getByText('Pronto para revisão');

    // Assert
    expect({ english, ending, portuguese }).toEqual({
      english: expect.anything(),
      ending: expect.anything(),
      portuguese: expect.anything(),
    });
  });
});
