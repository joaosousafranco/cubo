import type { Notice } from '@cubo/contract/contract/Notices';
import type { OfficeSnapshot, StaffMemberView } from '@cubo/contract/contract/OfficeSnapshot';
import { NOTICE_REQUIREMENTS_MAX } from '@cubo/contract/kernel/Spec';
import { WrittenOutTexts } from '@cubo/contract/kernel/WrittenOutTexts';
import type { TFunction } from 'i18next';
import type { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import type { DrawerTarget } from '../../app/useDrawer';
import { cutText } from '../drawer/cutText';
import { everyText } from '../repeat/repeatText';

const names = new WrittenOutTexts();

export type NoticeTone = 'info' | 'success' | 'warning' | 'error';

/** A stretch of time as a person reads it: hours up to two days, then days. */
function formatHours(hours: number, t: TFunction): string {
  return hours < 48
    ? t('time.hours', { count: hours })
    : t('time.days', { count: Math.round(hours / 24) });
}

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
        title: t('toast.hiredUser', { name, type: typeTitle(notice.agentTypeId) }),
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
    case 'left':
      return {
        title: t('toast.left', { count: notice.names.length, name: notice.names[0] }),
        ...(notice.names.length > 1 ? { detail: notice.names.join(', ') } : {}),
        tone: 'info',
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
          detail: t('toast.hiredAutoDetail', { name, type: typeTitle(notice.agentTypeId) }),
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
        detail: cutText(t, notice.question, notice.questionCut),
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
        title: t('toast.told', {
          name,
          action: cutText(t, notice.action, notice.actionCut),
          count: notice.count ?? 1,
        }),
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
    case 'securityRules':
      return { title: t('toast.securityRules', { count: notice.count }), tone: 'info' };
    case 'taskFailed':
      return {
        title: t('toast.taskFailed', { title: notice.title }),
        detail: notice.message,
        tone: 'error',
        ...about,
        ...atTask(notice.taskId),
      };
    case 'eventTriggerRemoved':
      return {
        title: t('toast.eventTriggerRemoved', { title: notice.title }),
        detail: t('toast.eventTriggerRemovedDetail', { source: notice.sourceName }),
        tone: 'warning',
        ...about,
        ...atTask(notice.taskId),
      };
    case 'eventSourceRefused':
      return {
        title: t('toast.eventSourceRefused', { name: notice.sourceName }),
        detail: t('toast.eventSourceRefusedDetail', { count: notice.count }),
        tone: 'warning',
      };
    case 'eventSourceBadSignature':
      return {
        title: t('toast.eventSourceBadSignature', { name: notice.sourceName }),
        detail: t('toast.eventSourceBadSignatureDetail', { count: notice.count }),
        tone: 'warning',
      };
    case 'eventSourcePaused':
      return {
        title: t('toast.eventSourcePaused', { name: notice.sourceName }),
        detail: t('toast.eventSourcePausedDetail'),
        tone: 'warning',
      };
    case 'playbook': {
      const playbook = names.quotable(notice.playbook);
      const step = names.quotable(notice.step);
      return {
        title: notice.refusedChecks
          ? t('toast.playbook.blockedRefused', {
              playbook,
              step,
              count: notice.refusedChecks.length,
              checks: notice.refusedChecks.map((check) => `“${names.quotable(check)}”`).join(', '),
            })
          : t(`toast.playbook.${notice.event}`, { playbook, step }),
        detail: notice.title,
        tone: notice.event === 'done' ? 'success' : 'warning',
        ...about,
        ...atTask(notice.taskId),
      };
    }
    case 'alreadyMerged':
      return {
        title: t('toast.alreadyMerged', { base: notice.into }),
        detail: notice.title,
        tone: 'success',
        ...about,
        ...atTask(notice.taskId),
      };
    case 'workKept':
      return {
        title: t('toast.workKept'),
        detail: t('toast.workKeptAt', {
          task: notice.title,
          branch: notice.branch,
          folder: notice.folder,
        }),
        tone: 'warning',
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
    default:
      // A newer office may send a kind this page does not know yet: it reads as a neutral update, never as an error.
      return { title: t('toast.unknownKind'), tone: 'info' };
  }
}
