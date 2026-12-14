import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';

import type { HarnessView } from '#shared/contract/OfficeSnapshot';
import type { TierMap } from '#shared/kernel/Models';

import '../../i18n/i18n';
import { aHarness, NOW } from '../../../test/fixtures';
import { ModelPicker } from './ModelPicker';
import { TierMapFields } from './TierMapFields';

const catalog = aHarness({
  tierMap: { standard: 'sonnet' },
  probe: {
    agentName: 'claude',
    models: [
      { id: 'opus', name: 'Opus' },
      { id: 'sonnet', name: 'Sonnet' },
    ],
    modes: [],
    authMethods: [],
    supportsResume: true,
    needsSignIn: false,
    probedAt: NOW,
  },
});

function Picker({ initial, harness, seen }: { initial: string; harness?: HarnessView; seen: string[] }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <label htmlFor="model">Model</label>
      <ModelPicker
        id="model"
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

describe('ModelPicker', () => {
  it('offers the default, the tiers with the models they run on, and the catalog', () => {
    // Act
    render(<Picker initial="" harness={catalog} seen={[]} />);

    // Assert
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Default',
      'Pro',
      'Standard · sonnet',
      'Lite',
      'Opus',
      'Sonnet',
      'Another model…',
    ]);
  });

  it('picks a tier or a model from the catalog', async () => {
    // Arrange
    const seen: string[] = [];
    const user = userEvent.setup();
    render(<Picker initial="" harness={catalog} seen={seen} />);

    // Act
    await user.selectOptions(screen.getByLabelText('Model'), 'Pro');
    await user.selectOptions(screen.getByLabelText('Model'), 'Opus');

    // Assert
    expect(seen).toEqual(['tier:pro', 'opus']);
  });

  it('takes another model typed in when the catalog does not list it', async () => {
    // Arrange
    const seen: string[] = [];
    const user = userEvent.setup();
    render(<Picker initial="" seen={seen} />);

    // Act
    await user.selectOptions(screen.getByLabelText('Model'), 'Another model…');
    await user.type(screen.getByLabelText('Model id'), 'x');

    // Assert
    expect({ seen, alert: screen.queryByRole('alert') }).toEqual({ seen: ['', 'x'], alert: null });
  });

  it('says when a chosen model is no longer in the catalog', () => {
    // Act
    render(<Picker initial="gpt-old" harness={catalog} seen={[]} />);

    // Assert
    expect({
      typed: screen.getByLabelText('Model id'),
      alert: screen.getByRole('alert').textContent,
    }).toEqual({ typed: expect.objectContaining({ value: 'gpt-old' }), alert: '"gpt-old" is not in the catalog now.' });
  });
});

function Fields({ harness, seen }: { harness: HarnessView; seen: TierMap[] }) {
  const [value, setValue] = useState<TierMap>(harness.tierMap ?? {});
  return (
    <TierMapFields
      harness={harness}
      value={value}
      onChange={(next) => {
        seen.push(next);
        setValue(next);
      }}
    />
  );
}

describe('TierMapFields', () => {
  it('maps a tier to a model, suggesting the models the harness lists', async () => {
    // Arrange
    const seen: TierMap[] = [];
    const user = userEvent.setup();
    render(<Fields harness={catalog} seen={seen} />);
    const suggested = [...document.querySelectorAll('datalist option')].map((option) => option.textContent);

    // Act
    await user.type(screen.getByLabelText('Lite'), 'h');

    // Assert
    expect({ suggested, last: seen.at(-1) }).toEqual({
      suggested: ['Opus', 'Sonnet'],
      last: { standard: 'sonnet', lite: 'h' },
    });
  });

  it('suggests nothing for a harness never tested', () => {
    // Act
    render(<Fields harness={aHarness()} seen={[]} />);

    // Assert
    expect(document.querySelectorAll('datalist option')).toHaveLength(0);
  });
});
