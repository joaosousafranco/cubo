import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';

import {
  answering,
  communicationTestingApp,
  describePassThroughCommands,
  runCommand,
} from '../../../../test/CommunicationTesting';
import { FloorNotFoundFailure } from '../../../domain/models/FloorNotFoundFailure';
import { PermissionDesk } from '../../../domain/services/permission-desk/PermissionDesk';
import { RulesService } from '../../../domain/services/rules-service/RulesService';
import { RulesController } from './rules.controller';

describe('RulesController', () => {
  let app: INestApplication;
  let rules: RulesService;
  let desk: PermissionDesk;

  beforeEach(async () => {
    rules = mock<RulesService>({
      add: vi.fn().mockResolvedValue(Ok({ id: 'rule-1' })),
      update: answering(),
      accept: answering(),
      remove: answering(),
    });
    desk = mock<PermissionDesk>({ allowForGood: answering() });
    app = await communicationTestingApp({
      controllers: [RulesController],
      providers: [
        { provide: RulesService, useValue: rules },
        { provide: PermissionDesk, useValue: desk },
      ],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  const rule = { kind: 'instruction', title: 'Tests', text: 'Write tests first.' };

  describePassThroughCommands(
    () => app,
    [
      ['rules.add', rule, () => rules.add, [rule], { id: 'rule-1' }],
      [
        'rules.update',
        { ruleId: 'rule-1', off: true },
        () => rules.update,
        ['rule-1', { off: true }],
      ],
      ['rules.accept', { ruleId: 'rule-1' }, () => rules.accept, ['rule-1']],
      ['rules.remove', { ruleId: 'rule-1' }, () => rules.remove, ['rule-1']],
      [
        'rules.allowCard',
        { taskId: 'task-1', cardId: 'card-1', title: 'Allow: npm test' },
        () => desk.allowForGood,
        ['task-1', 'card-1', 'Allow: npm test'],
      ],
    ],
  );

  describe('#rules.add', () => {
    describe('happy path', () => {
      it('takes the mark of a rule you typed, and no digest of anyone’s', async () => {
        // Act
        await runCommand(app, 'rules.add', { ...rule, byTitle: true, digest: 'chosen' });

        // Assert
        expect(rules.add).toHaveBeenCalledWith({ ...rule, byTitle: true });
      });
    });

    describe('error handling', () => {
      it('answers why the rule could not be added', async () => {
        // Arrange
        vi.mocked(rules.add).mockResolvedValue(Fail(new FloorNotFoundFailure('nope')));

        // Act
        const result = await runCommand(app, 'rules.add', { ...rule, floorId: 'nope' });

        // Assert
        expect(result).toEqual({
          ok: false,
          failure: { name: 'FloorNotFoundFailure', floorId: 'nope' },
        });
      });
    });
  });
});
