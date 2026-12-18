import { Fail } from '@jsfsi-core/ts-crossplatform';
import { screen, within } from '@testing-library/react';
import { useEffect } from 'react';
import { anAgentType, aSnapshot } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { type DialogRequest, useDialogs } from './DialogsContext';

function Open({ request }: { request: DialogRequest }) {
  const { openDialog } = useDialogs();
  useEffect(() => openDialog(request), [openDialog, request]);
  return null;
}

const reviewer = anAgentType({
  id: 'reviewer',
  title: 'Reviewer',
  model: 'strong',
  effort: 'high',
  skills: ['review'],
  tools: ['web'],
  recurrent: true,
  builtIn: false,
});

const definitions = () =>
  Object.fromEntries(
    within(screen.getByRole('dialog'))
      .getAllByRole('term')
      .map((term) => [term.textContent, term.nextElementSibling?.textContent]),
  );

describe('ManifestDialog', () => {
  it('shows a type’s fields and persona, then its AGENT.md', async () => {
    // Arrange
    const { user } = renderWithOffice(
      <Open request={{ kind: 'manifest', agentTypeId: 'reviewer' }} />,
      {
        snapshot: aSnapshot({ agentTypes: [anAgentType(), reviewer] }),
      },
    );
    await screen.findByRole('dialog', { name: 'Reviewer as an AGENT.md' });
    const fields = definitions();
    const persona = screen.getByRole('region', { name: 'Persona' }).textContent;
    const skills = screen.getByRole('region', { name: 'Skills' }).textContent;
    const description = screen.getByText('Builds things.').tagName;

    // Act
    await user.click(screen.getByRole('radio', { name: 'Source' }));
    await user.click(screen.getByRole('radio', { name: 'Source' }));

    // Assert
    expect({ fields, persona, skills, description }).toEqual({
      fields: {
        Harness: 'Claude Code',
        'Default run mode': expect.any(String),
        Model: 'strong',
        Effort: 'high',
        'Office tools': 'Floor browser',
        'What its people may do': expect.stringContaining(','),
        'Its work repeats': 'Yes',
      },
      persona: 'Write good code.',
      skills: 'Skillsreview',
      description: 'P',
    });
    expect(screen.getByLabelText('Source').textContent).toContain(
      'model: strong\neffort: high\nskills: review\ntools: web\n',
    );
  });

  it('says what a bare type lacks', async () => {
    // Arrange
    renderWithOffice(<Open request={{ kind: 'manifest', agentTypeId: 'software-engineer' }} />, {
      snapshot: aSnapshot({
        harnesses: [],
        agentTypes: [
          anAgentType({
            description: '',
            instructions: ' ',
            tools: [],
            mayWrite: false,
            mayRun: false,
          }),
        ],
      }),
    });

    // Act
    await screen.findByRole('dialog');

    // Assert
    expect({
      fields: definitions(),
      skills: screen.getByRole('region', { name: 'Skills' }).textContent,
      description: screen.getByText('This type has no persona yet.'),
    }).toEqual({
      fields: {
        Harness: 'claude-code',
        'Default run mode': expect.any(String),
        Model: expect.any(String),
        Effort: "The harness's default",
        'Office tools': 'None',
        'What its people may do': 'None',
        'Its work repeats': 'No',
      },
      skills: 'SkillsNone',
      description: expect.anything(),
    });
  });

  it('edits a type’s AGENT.md, and stays open when it does not read', async () => {
    // Arrange
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'manifest', agentTypeId: 'reviewer' }} />,
      {
        snapshot: aSnapshot({ agentTypes: [reviewer] }),
      },
    );
    client.commandResults['agentTypes.saveManifest'] = Fail(
      new OfficeFailure({ name: 'InvalidAgentTypeFailure', reason: 'run-mode is one of …' }),
    );
    await screen.findByRole('dialog');

    // Act
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const editor = screen.getByLabelText('Edit');
    await user.clear(editor);
    const empty = screen.getByRole('button', { name: 'Save' }).hasAttribute('disabled');
    await user.type(editor, 'Read.');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect({
      empty,
      commands: client.commands,
      open: screen.queryByRole('dialog') !== null,
    }).toEqual({
      empty: true,
      commands: [
        { name: 'agentTypes.saveManifest', input: { text: 'Read.', agentTypeId: 'reviewer' } },
      ],
      open: true,
    });
  });

  it('writes a new type on the floor shown, or office-wide with no floor', async () => {
    // Arrange
    const onFloor = renderWithOffice(<Open request={{ kind: 'manifest' }} />, {
      snapshot: aSnapshot(),
    });
    await screen.findByRole('dialog', { name: 'New agent type from an AGENT.md' });
    const text = screen.getByLabelText('Edit');
    const template = text.textContent;
    await onFloor.user.click(screen.getByRole('button', { name: 'Save' }));
    const floorCommand = onFloor.client.commands[0]?.input;
    onFloor.unmount();
    const { user, client } = renderWithOffice(<Open request={{ kind: 'manifest' }} />, {
      snapshot: aSnapshot({ floors: [], harnesses: [] }),
    });
    await screen.findByRole('dialog');

    // Act
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect({
      template: template?.split('\n').slice(0, 4),
      floorCommand: JSON.stringify(floorCommand).includes('"floorId":"floor-1"'),
      officeCommand: client.commands[0]?.input,
      closed: screen.queryByRole('dialog'),
    }).toEqual({
      template: ['---', 'title: ', expect.stringMatching(/^run-mode: /), '---'],
      floorCommand: true,
      officeCommand: { text: expect.not.stringContaining('harness:') },
      closed: null,
    });
  });

  it('keeps a type on any harness when its AGENT.md is saved unchanged, and says so', async () => {
    // Arrange
    const anyHarness = { ...reviewer, anyHarness: true };
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'manifest', agentTypeId: 'reviewer' }} />,
      {
        snapshot: aSnapshot({ agentTypes: [anyHarness] }),
      },
    );
    await screen.findByRole('dialog');
    const harness = definitions().Harness;
    await user.click(screen.getByRole('radio', { name: 'Source' }));
    const source = screen.getByLabelText('Source').textContent;

    // Act
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect({ harness, source, saved: client.commands[0]?.input }).toEqual({
      harness: 'Any harness (the office’s: Claude Code)',
      source: expect.not.stringContaining('harness:'),
      saved: { text: expect.not.stringContaining('harness:'), agentTypeId: 'reviewer' },
    });
  });
});
