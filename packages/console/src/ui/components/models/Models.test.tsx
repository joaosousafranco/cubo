import type { HarnessProbeView, HarnessView } from '@cubo/contract/contract/OfficeSnapshot';
import type { TierMap } from '@cubo/contract/kernel/Models';
import { Fail } from '@jsfsi-core/ts-crossplatform';
import { act, render, screen } from '@testing-library/react';
import { useState } from 'react';

import '../../i18n/i18n';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aHarness, aSnapshot, NOW } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { setupUser } from '../../../../test/user';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { useSnapshot } from '../../app/OfficeHooks';
import { ModelPicker } from './ModelPicker';
import { TierMapFields } from './TierMapFields';

const PROBE: HarnessProbeView = {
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
};

const catalog = aHarness({ tierMap: { standard: 'sonnet' }, probe: PROBE });

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));

const unlisted = aHarness();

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

/** A picker on the office's own harness, so a new snapshot brings the list it probed. */
function OfficePicker({ initial }: { initial: string }) {
  const harness = useSnapshot().harnesses[0];
  return <Picker initial={initial} harness={harness} seen={[]} />;
}

describe('ModelPicker', () => {
  it('offers the default, the tiers with the models they run on, and the catalog', () => {
    // Act
    renderWithOffice(<Picker initial="" harness={catalog} seen={[]} />);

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
    const { user } = renderWithOffice(<Picker initial="" harness={catalog} seen={seen} />);

    // Act
    await user.selectOptions(screen.getByLabelText('Model'), 'Pro');
    await user.selectOptions(screen.getByLabelText('Model'), 'Opus');

    // Assert
    expect(seen).toEqual(['tier:pro', 'opus']);
  });

  it('takes another model typed in when the catalog does not list it', async () => {
    // Arrange
    const seen: string[] = [];
    const { user } = renderWithOffice(<Picker initial="" seen={seen} />);

    // Act
    await user.selectOptions(screen.getByLabelText('Model'), 'Another model…');
    await user.type(screen.getByLabelText('Model id'), 'x');

    // Assert
    expect({ seen, alert: screen.queryByRole('alert') }).toEqual({ seen: ['', 'x'], alert: null });
  });

  it('says when a chosen model is no longer in the catalog', () => {
    // Act
    renderWithOffice(<Picker initial="gpt-old" harness={catalog} seen={[]} />);

    // Assert
    expect({
      typed: screen.getByLabelText('Model id'),
      alert: screen.getByRole('alert').textContent,
    }).toEqual({
      typed: expect.objectContaining({ value: 'gpt-old' }),
      alert: '"gpt-old" is not in the catalog now.',
    });
  });

  it('offers to list the models of a harness that has no list yet', () => {
    // Act
    renderWithOffice(<Picker initial="opus" harness={unlisted} seen={[]} />);

    // Assert
    expect({
      button: screen.getByRole('button', { name: 'List models' }),
      typed: screen.getByLabelText('Model id'),
    }).toEqual({
      button: expect.objectContaining({ disabled: false }),
      typed: expect.objectContaining({ value: 'opus' }),
    });
  });

  it('offers no listing when the harness has a list or there is no harness', () => {
    // Act
    renderWithOffice(
      <>
        <Picker initial="" harness={catalog} seen={[]} />
        <Picker initial="" seen={[]} />
      </>,
    );

    // Assert
    expect(screen.queryByRole('button', { name: 'List models' })).toBeNull();
  });

  it('probes the harness to list its models and holds the button while it runs', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.heldCommands.add('harnesses.probe');
    const { user } = renderWithOffice(<Picker initial="" harness={unlisted} seen={[]} />, {
      client,
    });

    // Act
    await user.click(screen.getByRole('button', { name: 'List models' }));

    // Assert
    expect({
      commands: client.commands,
      button: screen.getByRole('button', { name: 'Listing models…' }),
    }).toEqual({
      commands: [{ name: 'harnesses.probe', input: { harnessId: 'claude-code' } }],
      button: expect.objectContaining({ disabled: true }),
    });
    await act(async () => client.releaseCommands());
  });

  it('keeps the typed model and says why when the harness offers no models', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['harnesses.probe'] = Fail(
      new OfficeFailure({ name: 'HarnessUnavailableFailure', message: 'no npx' }),
    );
    const { user } = renderWithOffice(<Picker initial="opus" harness={unlisted} seen={[]} />, {
      client,
    });

    // Act
    await user.click(screen.getByRole('button', { name: 'List models' }));
    const alert = await screen.findByRole('alert');

    // Assert
    expect({
      typed: screen.getByLabelText('Model id'),
      alert: alert.textContent,
      button: screen.getByRole('button', { name: 'List models' }),
    }).toEqual({
      typed: expect.objectContaining({ value: 'opus' }),
      alert: 'This harness offered no models. Type one.',
      button: expect.objectContaining({ disabled: false }),
    });
  });

  it('says so when a probed harness offered no models', () => {
    // Act
    renderWithOffice(
      <Picker initial="" harness={aHarness({ probe: { ...PROBE, models: [] } })} seen={[]} />,
    );

    // Assert
    expect(screen.getByRole('alert').textContent).toBe('This harness offered no models. Type one.');
  });

  it('picks the typed model in the list once the list arrives', async () => {
    // Arrange
    const { client } = renderWithOffice(<OfficePicker initial="opus" />, {
      snapshot: aSnapshot({ harnesses: [unlisted] }),
    });

    // Act
    await act(async () =>
      client.emit({ type: 'snapshot', snapshot: aSnapshot({ harnesses: [catalog] }) }),
    );

    // Assert
    expect({
      select: screen.getByLabelText('Model'),
      typed: screen.queryByLabelText('Model id'),
    }).toEqual({
      select: expect.objectContaining({ value: 'opus' }),
      typed: null,
    });
  });

  it('keeps a typed model the arriving list does not have, and says so', async () => {
    // Arrange
    const { client } = renderWithOffice(<OfficePicker initial="gpt-old" />, {
      snapshot: aSnapshot({ harnesses: [unlisted] }),
    });

    // Act
    await act(async () =>
      client.emit({ type: 'snapshot', snapshot: aSnapshot({ harnesses: [catalog] }) }),
    );

    // Assert
    expect({
      typed: screen.getByLabelText('Model id'),
      alert: screen.getByRole('alert').textContent,
    }).toEqual({
      typed: expect.objectContaining({ value: 'gpt-old' }),
      alert: '"gpt-old" is not in the catalog now.',
    });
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
    const user = setupUser();
    render(<Fields harness={catalog} seen={seen} />);
    const suggested = [...document.querySelectorAll('datalist option')].map(
      (option) => option.textContent,
    );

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
