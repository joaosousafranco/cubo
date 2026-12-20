import type { Notice } from '@cubo/contract/contract/Notices';
import type { OfficeSnapshot, StaffMemberView } from '@cubo/contract/contract/OfficeSnapshot';
import { NOTICE_REQUIREMENTS_MAX } from '@cubo/contract/kernel/Spec';
import type { TFunction } from 'i18next';
import type { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import type { DrawerTarget } from '../../app/useDrawer';
import { formatHours } from '../people/ReleaseCountdown';
import { everyText } from '../repeat/repeatText';

/** Words that start with a vowel letter but a consonant sound in English: a Unit Director, a UX Writer, a user. */
const CONSONANT_SOUND = /^(uni|use|usu|uti|ux|ui|eu|one)/i;

/** The English article a type's name takes, as the `an` context of a text, or none for `a`. */
function articleOf(word: string): { readonly context?: 'an' } {
  return /^[aeiou]/i.test(word) && !CONSONANT_SOUND.test(word) ? { context: 'an' } : {};
}

export type NoticeTone = 'info' | 'success' | 'warning' | 'error';

/** What a notice says, as its toast and the notifications list show it: the text, its tone, who it is about and where it opens. */
export type NoticeView = {
  readonly title: string;
  readonly detail?: string;
  readonly tone: NoticeTone;
  readonly tag?: string;
  readonly person?: StaffMemberView;
  readonly open?: DrawerTarget;
  /** A page of the console it links to. */
  readonly link?: string;
};

/** The notice in the reader's words. People and tasks still here are named as they are now, the others as they were. */
export function noticeView(
  selectors: OfficeSelectors,
  notice: Notice,
  snapshot: OfficeSnapshot,
  t: TFunction,
): NoticeView {
  const typeTitle = (agentTypeId: string) =>
    selectors.agentTypeById(snapshot, agentTypeId)?.title ?? agentTypeId;
  // A type's name after "a" or "an": English picks the article by its first sound; Portuguese names it with none.
  const typed = (agentTypeId: string) => {
    const type = typeTitle(agentTypeId);
    return { type, ...articleOf(type) };
  };
  const person = 'staffId' in notice ? selectors.personById(snapshot, notice.staffId) : undefined;
  const about = person ? { person } : {};
  const name = person?.name ?? ('name' in notice && notice.name ? notice.name : t('toast.someone'));
  const atTask = (taskId: string): Pick<NoticeView, 'open'> => {
    const task = selectors.taskById(snapshot, taskId);
    if (!task || task.status === 'closed') return person ? { open: { staffId: person.id } } : {};
    return { open: { staffId: task.staffId, taskId: task.id } };
  };
  switch (notice.kind) {
    case 'hired':
      return {
        title: t('toast.hiredUser', { name, ...typed(notice.agentTypeId) }),
        tone: 'success',
        ...about,
        ...(person ? { open: { staffId: person.id } } : {}),
      };
    case 'released':
      return {
        title:
          notice.withoutWorkHours === undefined
            ? t('toast.released', { name })
            : t('toast.releasedAfter', { name, time: formatHours(notice.withoutWorkHours, t) }),
        detail: t('toast.releasedDetail'),
        tone: 'warning',
      };
    case 'taskOutcome':
      if (notice.outcome === 'assigned')
        return {
          title: t('toast.assigned', { name }),
          tone: 'info',
          ...about,
          ...atTask(notice.taskId),
        };
      if (notice.outcome === 'hired') {
        return {
          title: t('toast.hiredAuto', { name }),
          detail: t('toast.hiredAutoDetail', { name, ...typed(notice.agentTypeId) }),
          tone: 'success',
          tag: t('toast.autoHiredTag'),
          ...about,
          ...atTask(notice.taskId),
        };
      }
      return {
        title: t('toast.queued'),
        detail: notice.staffId
          ? t('toast.queuedPerson', { name })
          : t('toast.queuedType', { type: typeTitle(notice.agentTypeId) }),
        tone: 'info',
        ...about,
        ...atTask(notice.taskId),
      };
    case 'delegated': {
      const to = person?.name ?? notice.toName ?? t('toast.someone');
      const type = typeTitle(notice.agentTypeId);
      return {
        title: notice.byName
          ? t('toast.delegated', { by: notice.byName, name: to, type })
          : t('toast.delegatedAnon', { name: to, type }),
        detail: notice.title,
        tone: 'info',
        ...about,
        ...atTask(notice.taskId),
      };
    }
    case 'needsYou':
      return {
        title: t('toast.needsYou', { name }),
        detail: notice.question,
        tone: 'warning',
        ...about,
        ...atTask(notice.taskId),
      };
    case 'repeating':
      return {
        title: t('toast.repeating', { name, every: everyText(notice.everySeconds, t) }),
        detail: notice.instruction,
        tone: 'info',
        ...about,
        ...atTask(notice.taskId),
      };
    case 'told':
      return {
        title: t('toast.told', { name, action: notice.action, count: notice.count ?? 1 }),
        detail: notice.title,
        tone: 'info',
        ...about,
        ...atTask(notice.taskId),
      };
    case 'leadAnswered':
      return {
        title: t('toast.leadAnswered', { lead: notice.leadName, name, count: notice.count }),
        detail: notice.title,
        tone: 'info',
        ...about,
        ...atTask(notice.taskId),
      };
    case 'health':
      return {
        title: t('toast.recovered', { count: notice.count }),
        detail: t('toast.recoveredDetail'),
        tone: 'warning',
      };
    case 'taskFailed':
      return {
        title: t('toast.taskFailed', { title: notice.title }),
        detail: notice.message,
        tone: 'error',
        ...about,
        ...atTask(notice.taskId),
      };
    case 'playbook':
      return {
        title: t(`toast.playbook.${notice.event}`, {
          playbook: notice.playbook,
          step: notice.step,
        }),
        detail: notice.title,
        tone: notice.event === 'done' ? 'success' : 'warning',
        ...about,
        ...atTask(notice.taskId),
      };
    case 'alreadyMerged':
      return {
        title: t('toast.alreadyMerged', { base: notice.into }),
        detail: notice.title,
        tone: 'success',
        ...about,
        ...atTask(notice.taskId),
      };
    case 'libraryCleaned':
      return {
        title:
          notice.removed === 0
            ? t('toast.libraryKeptOnly', { count: notice.kept, floor: notice.floorName })
            : `${t('toast.libraryCleaned', { count: notice.removed, floor: notice.floorName })}${
                notice.kept > 0 ? t('toast.libraryKept', { count: notice.kept }) : ''
              }`,
        tone: 'info',
      };
    case 'specApplied': {
      // Each list names at most NOTICE_REQUIREMENTS_MAX; an intended change has too few deltas for both to run over, so
      // the ones not named are written ones only when the written list is full.
      const hidden = notice.applied.length === NOTICE_REQUIREMENTS_MAX ? notice.more : 0;
      const detail = [
        notice.applied.join(', '),
        notice.skipped.length > 0
          ? t('toast.specSkipped', { titles: notice.skipped.join(', ') })
          : '',
      ]
        .filter(Boolean)
        .join(' · ');
      return {
        title: t('toast.specApplied', {
          count: notice.applied.length + hidden,
          task: notice.title,
        }),
        detail,
        tone: 'info',
        ...about,
        link: `/floors/${notice.floorId}/rules?rules=spec`,
      };
    }
  }
}
