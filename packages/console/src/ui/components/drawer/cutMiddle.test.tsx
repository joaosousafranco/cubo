import type { PermissionRequestView } from '@cubo/contract/contract/OfficeSnapshot';
import { TaskStates } from '@cubo/contract/kernel/TaskStates';
import { act, screen } from '@testing-library/react';
import { aSnapshot, aTask, NOW } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { settle } from '../../../../test/settle';
import { Attention } from '../../../domain/models/Attention';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { Review } from '../../../domain/models/Review';
import { SentenceRules } from '../../../domain/models/SentenceRules';
import i18n from '../../i18n/i18n';
import { DecideList } from '../attention/DecideList';
import { RequestCard } from './PermissionCard';

const ATTENTION = new Attention(
  new OfficeSelectors(new TaskStates()),
  new Review(new TaskStates()),
  new SentenceRules(new OfficeSelectors(new TaskStates())),
);

const request: PermissionRequestView = {
  id: 'card-1',
  title: 'Run it',
  digest: 'same',
  detail: 'the startthe end',
  detailCut: 12,
  detailCutAt: 9,
  requestedAt: NOW,
  options: [{ id: 'ok', name: 'Allow', kind: 'allow_once' }],
  review: { verdict: 'failed', cause: 'too-long', ms: 0, unchecked: ['Block spending money'] },
};
const snapshot = aSnapshot({
  sentenceRules: true,
  tasks: [aTask({ id: 'task-1', status: 'waiting', pendingPermission: request })],
});

const places = [
  ['its card', () => <RequestCard request={request} personName="Ada" onAnswer={() => undefined} />],
  [
    'its row',
    () => (
      <DecideList decisions={ATTENTION.decisions(snapshot)} ready={[]} onOpened={() => undefined} />
    ),
  ],
] as const;

describe.each(places)('a request with its middle left out, on %s', (_place, place) => {
  describe('Render', () => {
    it.each([
      ['en', 'Too long to show whole: 12 characters are left out of the middle of the text.'],
      ['pt-PT', 'Demasiado longo para mostrar por inteiro: faltam 12 caracteres do meio do texto.'],
    ])('says it above the text too, in %s', async (language, notice) => {
      // Arrange
      renderWithOffice(place(), { snapshot });
      await settle();

      // Act
      await act(() => i18n.changeLanguage(language));

      // Assert
      expect(screen.getByText(notice).compareDocumentPosition(screen.getByText(/the start/))).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
    });

    it.each([
      ['en', '… (cut here: 12 characters left out of the middle) …'],
      ['pt-PT', '… (cortado aqui: faltam 12 caracteres do meio) …'],
    ])('says so where the cut is, in %s', async (language, marker) => {
      // Arrange
      renderWithOffice(place(), { snapshot });
      await settle();

      // Act
      await act(() => i18n.changeLanguage(language));

      // Assert
      expect(screen.getByText(/the start/).textContent).toBe(`the start\n\n${marker}\n\nthe end`);
    });
  });
});
