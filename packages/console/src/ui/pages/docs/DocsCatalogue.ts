import { DOCS_MEDIA_URL } from '@cubo/contract/kernel/DocsMedia';
import {
  BookOpen,
  CircleHelp,
  ClipboardCheck,
  LayoutGrid,
  Lightbulb,
  type LucideIcon,
  Rocket,
  Settings,
  Users,
  Wrench,
} from 'lucide-react';

import type { DocsVideo } from '../../../domain/models/DocsVideo';

/** A question: how many numbered steps and tips its copy holds (`s1…`, `t1…` in `docs.sections.<section>.topics.<id>`). */
export type DocsTopic = {
  readonly id: string;
  readonly steps: number;
  readonly tips: number;
  /** About rules written as sentences: left out, search included, while the office does not check them. */
  readonly sentenceRules?: true;
};

export type DocsSection = {
  readonly id: string;
  readonly icon: LucideIcon;
  readonly topics: readonly DocsTopic[];
};

/** How many first steps the page opens with (`docs.firstSteps.s1…`). */
export const FIRST_STEPS = 6;

/** The sections of the page, in order, each with its questions. */
export const DOCS_SECTIONS: readonly DocsSection[] = [
  {
    id: 'basics',
    icon: CircleHelp,
    topics: [
      { id: 'whatIsCubo', steps: 0, tips: 2 },
      { id: 'firstFloor', steps: 4, tips: 1 },
      { id: 'hirePeople', steps: 3, tips: 2 },
    ],
  },
  {
    id: 'useCases',
    icon: Lightbulb,
    topics: [
      { id: 'software', steps: 5, tips: 2 },
      { id: 'growth', steps: 6, tips: 2 },
      { id: 'support', steps: 5, tips: 2 },
      { id: 'documents', steps: 4, tips: 2 },
      { id: 'research', steps: 5, tips: 1 },
      { id: 'ownType', steps: 4, tips: 2 },
    ],
  },
  {
    id: 'floor',
    icon: LayoutGrid,
    topics: [
      { id: 'officeBoard', steps: 3, tips: 2 },
      { id: 'wall', steps: 3, tips: 1 },
      { id: 'followPerson', steps: 3, tips: 1 },
      { id: 'fileViewer', steps: 2, tips: 2 },
      { id: 'dock', steps: 2, tips: 7 },
    ],
  },
  {
    id: 'work',
    icon: Rocket,
    topics: [
      { id: 'newTask', steps: 4, tips: 2 },
      { id: 'attachments', steps: 2, tips: 3 },
      { id: 'interruptSteer', steps: 3, tips: 1 },
      { id: 'needsReply', steps: 3, tips: 2 },
      { id: 'palette', steps: 2, tips: 2 },
      { id: 'repeating', steps: 3, tips: 3 },
    ],
  },
  {
    id: 'team',
    icon: Users,
    topics: [
      { id: 'agentTypes', steps: 3, tips: 2 },
      { id: 'delegation', steps: 3, tips: 2 },
      { id: 'directorNotebook', steps: 2, tips: 1 },
      { id: 'models', steps: 2, tips: 1 },
    ],
  },
  {
    id: 'review',
    icon: ClipboardCheck,
    topics: [
      { id: 'attention', steps: 3, tips: 7 },
      { id: 'reviewDesk', steps: 3, tips: 1 },
      { id: 'merge', steps: 3, tips: 2 },
      { id: 'rewind', steps: 2, tips: 1 },
    ],
  },
  {
    id: 'library',
    icon: BookOpen,
    topics: [
      { id: 'playbooks', steps: 3, tips: 1 },
      { id: 'rules', steps: 3, tips: 3 },
      { id: 'ownWords', steps: 5, tips: 3, sentenceRules: true },
      { id: 'reviewer', steps: 6, tips: 3, sentenceRules: true },
      { id: 'scripts', steps: 3, tips: 3 },
      { id: 'installTools', steps: 7, tips: 4 },
      { id: 'connections', steps: 2, tips: 2 },
      { id: 'apps', steps: 3, tips: 3 },
    ],
  },
  {
    id: 'setup',
    icon: Settings,
    topics: [
      { id: 'harness', steps: 4, tips: 1 },
      { id: 'officeQuestions', steps: 2, tips: 3 },
      { id: 'usage', steps: 2, tips: 1 },
      { id: 'themeLanguage', steps: 2, tips: 1 },
      { id: 'eventSources', steps: 8, tips: 6 },
      { id: 'signedEvents', steps: 5, tips: 3 },
    ],
  },
  {
    id: 'problems',
    icon: Wrench,
    topics: [
      { id: 'waiting', steps: 2, tips: 1 },
      { id: 'signIn', steps: 2, tips: 1 },
      { id: 'restart', steps: 2, tips: 1 },
      { id: 'newLink', steps: 2, tips: 3 },
      { id: 'approvals', steps: 2, tips: 2 },
    ],
  },
];

/** The id of the section of videos in links (`#videos`, `#videos-<id>`). */
export const VIDEOS_ANCHOR = 'videos';

export { DOCS_MEDIA_URL };

const recording = (id: string, language: 'en' | 'pt', minutes: number) => ({
  src: `${DOCS_MEDIA_URL}/cubo-${id}-${language}.mp4`,
  poster: `${DOCS_MEDIA_URL}/cubo-${id}-${language}.jpg`,
  minutes,
});

const video = (id: string, en: number, pt: number): DocsVideo => ({
  id,
  versions: { en: recording(id, 'en', en), pt: recording(id, 'pt', pt) },
});

/** The overview, which opens the videos. */
export const DOCS_OVERVIEW_VIDEO: DocsVideo = video('overview', 1.8, 1.8);

/** The walkthroughs, each under the section it belongs to (a section's id), in the section's order. */
export const DOCS_VIDEO_GROUPS: readonly {
  readonly section: string;
  readonly videos: readonly DocsVideo[];
}[] = [
  { section: 'work', videos: [video('giveTask', 0.9, 0.9)] },
  { section: 'team', videos: [video('team', 1.1, 1.1)] },
  { section: 'review', videos: [video('review', 0.8, 0.8)] },
  { section: 'library', videos: [video('library', 0.8, 0.8)] },
  { section: 'setup', videos: [video('harnesses', 0.7, 0.7)] },
];

/** Every video, the overview first. */
export const DOCS_VIDEOS: readonly DocsVideo[] = [
  DOCS_OVERVIEW_VIDEO,
  ...DOCS_VIDEO_GROUPS.flatMap((group) => group.videos),
];
