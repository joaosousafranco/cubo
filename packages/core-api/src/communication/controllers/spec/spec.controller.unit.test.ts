import { Fail, mock } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';
import {
  answering,
  communicationTestingApp,
  describePassThroughCommands,
  runCommand,
} from '../../../../test/CommunicationTesting';
import { InvalidSpecFailure } from '../../../domain/models/InvalidSpecFailure';
import { SpecNotFoundFailure } from '../../../domain/models/SpecNotFoundFailure';
import { SpecService } from '../../../domain/services/spec-service/SpecService';
import { SpecController } from './spec.controller';

describe('SpecController', () => {
  let app: INestApplication;
  let spec: SpecService;

  beforeEach(async () => {
    spec = mock<SpecService>({
      addCapability: answering(),
      updateCapability: answering(),
      removeCapability: answering(),
      keep: answering(),
      addRequirement: answering(),
      updateRequirement: answering(),
      removeRequirement: answering(),
    });
    app = await communicationTestingApp({
      controllers: [SpecController],
      providers: [{ provide: SpecService, useValue: spec }],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  const scenarios = [{ when: 'a', then: 'b' }];

  describePassThroughCommands(
    () => app,
    [
      [
        'spec.addCapability',
        { floorId: 'floor-1', name: 'Search', description: 'Find.' },
        () => spec.addCapability,
        ['floor-1', { name: 'Search', description: 'Find.' }],
      ],
      [
        'spec.updateCapability',
        { capabilityId: 'cap-1', name: 'Find' },
        () => spec.updateCapability,
        ['cap-1', { name: 'Find' }],
      ],
      ['spec.removeCapability', { capabilityId: 'cap-1' }, () => spec.removeCapability, ['cap-1']],
      ['spec.keep', { capabilityId: 'cap-1' }, () => spec.keep, ['cap-1']],
      [
        'spec.addRequirement',
        { capabilityId: 'cap-1', title: 'T', statement: 'S', scenarios },
        () => spec.addRequirement,
        ['cap-1', { title: 'T', statement: 'S', scenarios }],
      ],
      [
        'spec.updateRequirement',
        {
          capabilityId: 'cap-1',
          requirementId: 'req-1',
          title: 'T2',
          scenarios: [{ id: 's', ...scenarios[0] }],
        },
        () => spec.updateRequirement,
        ['cap-1', 'req-1', { title: 'T2', scenarios: [{ id: 's', when: 'a', then: 'b' }] }],
      ],
      [
        'spec.removeRequirement',
        { capabilityId: 'cap-1', requirementId: 'req-1' },
        () => spec.removeRequirement,
        ['cap-1', 'req-1'],
      ],
    ],
  );

  describe('error handling', () => {
    it('answers a failure by its name and fields', async () => {
      // Arrange
      vi.mocked(spec.addCapability).mockResolvedValue(
        Fail(new InvalidSpecFailure('name', 'Name the capability.', 'nameMissing')),
      );
      vi.mocked(spec.keep).mockResolvedValue(Fail(new SpecNotFoundFailure('cap-9')));

      // Act
      const invalid = await runCommand(app, 'spec.addCapability', {
        floorId: 'floor-1',
        name: '',
        description: '',
      });
      const missing = await runCommand(app, 'spec.keep', { capabilityId: 'cap-9' });

      // Assert
      expect({ invalid, missing }).toEqual({
        invalid: {
          ok: false,
          failure: {
            name: 'InvalidSpecFailure',
            field: 'name',
            message: 'Name the capability.',
            why: 'nameMissing',
          },
        },
        missing: { ok: false, failure: { name: 'SpecNotFoundFailure', capabilityId: 'cap-9' } },
      });
    });
  });
});
