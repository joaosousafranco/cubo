import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';
import { aDesign } from '../../../../test/builders';
import {
  answering,
  communicationTestingApp,
  describePassThroughCommands,
  runCommand,
} from '../../../../test/CommunicationTesting';
import { TestModels } from '../../../../test/TestModels';
import { DesignNotFoundFailure } from '../../../domain/models/DesignNotFoundFailure';
import { DesignRules } from '../../../domain/models/DesignRules';
import { DeckExports } from '../../../domain/services/deck-exports/DeckExports';
import { DesignStudio } from '../../../domain/services/design-studio/DesignStudio';
import { DesignsController } from './designs.controller';

const models = new TestModels();

describe('DesignsController', () => {
  let app: INestApplication;
  let designs: DesignStudio;
  let deckExports: DeckExports;

  beforeEach(async () => {
    designs = mock<DesignStudio>({
      get: vi.fn().mockReturnValue(Ok(aDesign())),
      vote: answering(),
      feedback: answering(),
      remove: answering(),
    });
    deckExports = mock<DeckExports>({ export: answering() });
    app = await communicationTestingApp({
      controllers: [DesignsController],
      providers: [
        { provide: DesignStudio, useValue: designs },
        { provide: DeckExports, useValue: deckExports },
        { provide: DesignRules, useValue: models.designRules },
      ],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  describePassThroughCommands(
    () => app,
    [
      [
        'designs.vote',
        { designId: 'd-1', optionId: 'a', note: 'This one' },
        () => designs.vote,
        ['d-1', 'a', 'This one'],
      ],
      [
        'designs.feedback',
        { designId: 'd-1', text: 'Bigger', screenId: 's-1' },
        () => designs.feedback,
        ['d-1', 'Bigger', { screenId: 's-1' }],
      ],
      ['designs.remove', { designId: 'd-1' }, () => designs.remove, ['d-1']],
      [
        'designs.export',
        { designId: 'd-1', format: 'pdf', language: 'pt' },
        () => deckExports.export,
        ['d-1', 'pdf', 'pt'],
      ],
      [
        'designs.export',
        { designId: 'd-1', format: 'pptx' },
        () => deckExports.export,
        ['d-1', 'pptx', 'en'],
      ],
    ],
  );

  describe('#designs.pages', () => {
    describe('happy path', () => {
      it('answers with every page of the design', async () => {
        // Act
        const result = await runCommand(app, 'designs.pages', { designId: 'design-1' });

        // Assert
        expect(result).toEqual({
          ok: true,
          value: JSON.parse(JSON.stringify(models.designRules.pagesOf(aDesign()))),
        });
      });
    });

    describe('error handling', () => {
      it('answers that the design is not there', async () => {
        // Arrange
        vi.mocked(designs.get).mockReturnValue(Fail(new DesignNotFoundFailure('nope')));

        // Act
        const result = await runCommand(app, 'designs.pages', { designId: 'nope' });

        // Assert
        expect(result).toEqual({
          ok: false,
          failure: { name: 'DesignNotFoundFailure', designId: 'nope' },
        });
      });
    });
  });
});
