import type { HarnessView } from '@cubo/contract/contract/OfficeSnapshot';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';

import '../../i18n/i18n';
import { aHarness, NOW } from '../../../../test/fixtures';
import { EffortPicker } from './EffortPicker';

const offering = aHarness({
  probe: {
    agentName: 'agent',
    models: [],
    efforts: [
      { id: 'low', name: 'Low' },
      { id: 'high', name: 'High' },
    ],
    modes: [],
    authMethods: [],
    supportsResume: true,
    needsSignIn: false,
    probedAt: NOW,
  },
});

function Picker({
  initial,
  harness,
  seen,
}: {
  initial: string;
  harness?: HarnessView;
  seen: string[];
}) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <label htmlFor="effort">Effort</label>
      <EffortPicker
        id="effort"
        value={value}
        onChange={(next) => {
          seen.push(next);
          setValue(next);
        }}
        harness={harness}
        defaultLabel="Default"
      />
    </>
  );
}

describe('EffortPicker', () => {
  it('offers the default, the efforts the harness lists, and another', () => {
    // Act
    render(<Picker initial="" harness={offering} seen={[]} />);

    // Assert
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Default',
      'Low',
      'High',
      'Another effort…',
    ]);
  });

  it('picks a listed effort, and back to the default', async () => {
    // Arrange
    const seen: string[] = [];
    const user = userEvent.setup();
    render(<Picker initial="" harness={offering} seen={seen} />);

    // Act
    await user.selectOptions(screen.getByLabelText('Effort'), 'High');
    await user.selectOptions(screen.getByLabelText('Effort'), 'Default');

    // Assert
    expect(seen).toEqual(['high', '']);
  });

  it('takes another effort typed in when the harness lists none', async () => {
    // Arrange
    const seen: string[] = [];
    const user = userEvent.setup();
    render(<Picker initial="" seen={seen} />);

    // Act
    await user.selectOptions(screen.getByLabelText('Effort'), 'Another effort…');
    await user.type(screen.getByLabelText('Effort id'), 'max');

    // Assert
    expect(seen.at(-1)).toBe('max');
  });

  it('shows an effort the harness does not list as typed in', () => {
    // Act
    render(<Picker initial="max" harness={offering} seen={[]} />);

    // Assert
    expect(screen.getByLabelText('Effort id')).toHaveValue('max');
  });
});
