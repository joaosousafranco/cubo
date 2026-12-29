import type { FloorView } from '@cubo/contract/contract/OfficeSnapshot';
import { PERSON_RUN_MARK } from '@cubo/contract/kernel/Apps';
import { Autonomy } from '@cubo/contract/kernel/Autonomy';
import { WrittenOutTexts } from '@cubo/contract/kernel/WrittenOutTexts';
import { useInjection } from '@jsfsi-core/ts-react';
import {
  AppWindow,
  BookOpen,
  Bot,
  Building2,
  Cable,
  ChartColumn,
  ClipboardList,
  ClipboardPlus,
  Eye,
  FileText,
  FolderOpen,
  Gauge,
  History,
  Languages,
  ListChecks,
  type LucideIcon,
  Monitor,
  Moon,
  Pause,
  Pencil,
  Pin,
  PinOff,
  Play,
  Plug,
  Plus,
  Repeat2,
  ScrollText,
  Settings,
  Square,
  SquarePlus,
  Sun,
  User,
  Users,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { Apps } from '../../../domain/models/Apps';
import type { CatchUpRange } from '../../../domain/models/CatchUp';
import { FloorLeads } from '../../../domain/models/FloorLeads';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import type { PaletteEntry, PaletteMemory } from '../../../domain/models/Palette';
import { Repeats } from '../../../domain/models/Repeats';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { PreferencesService } from '../../../domain/services/preferences-service/PreferencesService';
import { useSnapshot } from '../../app/OfficeHooks';
import { LANGUAGE_NAMES } from '../../app/shell/MenuSheet';
import type { Theme } from '../../app/useTheme';
import { chooseLanguage, currentLanguage, LANGUAGES } from '../../i18n/i18n';
import { useDialogs } from '../dialogs/DialogsContext';
import { stateWords } from '../people/StatusBadge';

/** One of the palette's own commands. */
export type PaletteCommand = {
  readonly id: string;
  readonly label: string;
  readonly icon: LucideIcon;
  readonly run: () => void;
  /** The command line it starts, for an app's command: shown, and asked about once more, before it runs. */
  readonly line?: string;
};

/** What the palette lists: an entry it found, or the task the search would start on a floor. */
export type PaletteItem =
  | PaletteEntry<PaletteCommand>
  | {
      readonly kind: 'newTask';
      readonly key: string;
      readonly text: string;
      readonly floor: FloorView;
    };

/** Something to do with an item; the first of an item's actions is what Enter does. */
export type PaletteAction = {
  readonly id: string;
  readonly label: string;
  readonly icon: LucideIcon;
  readonly run: () => void;
  /** It changes something that is hard to undo, so Enter asks once more. */
  readonly confirm?: boolean;
  /** The command line it starts, shown in full while it asks. */
  readonly line?: string | undefined;
  /** The palette stays open after it, as for pinning. */
  readonly stay?: boolean;
};

/** An item's actions: there is always one, what Enter does. */
export type Actions = readonly [PaletteAction, ...PaletteAction[]];

/** How an item reads in the list. */
export type ItemView = {
  readonly icon: LucideIcon;
  readonly title: string;
  readonly detail?: string | undefined;
};

const ACTIVE = new Set(['queued', 'starting', 'working', 'waiting']);

type Context = {
  /** The floor the palette works on: the one open, or the first. */
  readonly floor: FloorView | undefined;
  readonly memory: PaletteMemory;
  readonly pin: (key: string) => void;
  readonly chooseTheme: (theme: Theme) => void;
};

/** The palette's own commands, the ones for a floor only when there is one. */
function useCommands(
  floor: FloorView | undefined,
  chooseTheme: (theme: Theme) => void,
): PaletteCommand[] {
  const floorApps = useInjection(Apps);
  const texts = useInjection(WrittenOutTexts);
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { openDialog } = useDialogs();
  const snapshot = useSnapshot();
  const { run: runCommand } = useInjection(OfficeStore);
  const preferences = useInjection(PreferencesService);
  const go = (to: string) => () => navigate(to);
  const apps = floor
    ? floorApps.appsOn(snapshot, floor.id).flatMap((app) => [
        {
          id: `app-${app.id}`,
          icon: AppWindow,
          label: t('palette.command.openApp', { title: app.title }),
          run: () => openDialog({ kind: 'app', appId: app.id }),
        },
        ...app.commands
          .filter((command) => app.grants.commands.includes(command.name))
          .map((command) => ({
            id: `app-${app.id}-${command.name}`,
            icon: Play,
            label: t('palette.command.runApp', {
              title: texts.writtenOut(app.title),
              command: texts.writtenOut(command.title),
            }),
            line: texts.writtenOut(command.run),
            run: () =>
              void runCommand('apps.run', {
                appId: app.id,
                command: command.name,
                floorId: floor.id,
                mark: PERSON_RUN_MARK,
              }),
          })),
      ])
    : [];
  const onFloor = floor
    ? [
        {
          id: 'newTask',
          icon: ClipboardPlus,
          label: t('palette.command.newTask'),
          run: () => openDialog({ kind: 'newTask', floorId: floor.id }),
        },
        {
          id: 'addDepartment',
          icon: SquarePlus,
          label: t('palette.command.addDepartment'),
          run: () => openDialog({ kind: 'department', floorId: floor.id }),
        },
        {
          id: 'tasks',
          icon: ClipboardList,
          label: t('palette.command.tasks'),
          run: go(`/floors/${floor.id}/tasks`),
        },
        {
          id: 'automations',
          icon: Repeat2,
          label: t('palette.command.automations'),
          run: go(`/floors/${floor.id}/tasks?view=automations`),
        },
        {
          id: 'files',
          icon: FolderOpen,
          label: t('palette.command.files'),
          run: go(`/floors/${floor.id}/files`),
        },
        {
          id: 'rules',
          icon: ScrollText,
          label: t('palette.command.rules'),
          run: go('/library?tab=rules'),
        },
        {
          id: 'autonomy',
          icon: Gauge,
          label: t('palette.command.autonomy'),
          run: go('/library?tab=rules&rules=autonomy'),
        },
      ]
    : [];
  const language = currentLanguage(i18n.language);
  const catchUp = (range: CatchUpRange) => () => openDialog({ kind: 'catchUp', range });
  return [
    {
      id: 'catchUpLeft',
      icon: History,
      label: t('palette.command.catchUpLeft'),
      run: catchUp('left'),
    },
    {
      id: 'catchUpHours',
      icon: History,
      label: t('palette.command.catchUpHours'),
      run: catchUp('hours'),
    },
    {
      id: 'catchUpDay',
      icon: History,
      label: t('palette.command.catchUpDay'),
      run: catchUp('day'),
    },
    ...onFloor,
    ...apps,
    { id: 'review', icon: Eye, label: t('palette.command.review'), run: go('/review') },
    { id: 'usage', icon: ChartColumn, label: t('palette.command.usage'), run: go('/usage') },
    { id: 'library', icon: BookOpen, label: t('palette.command.library'), run: go('/library') },
    {
      id: 'playbooks',
      icon: ListChecks,
      label: t('palette.command.playbooks'),
      run: go('/library?tab=playbooks'),
    },
    {
      id: 'connections',
      icon: Cable,
      label: t('palette.command.connections'),
      run: go('/library?tab=connections'),
    },
    { id: 'apps', icon: AppWindow, label: t('palette.command.apps'), run: go('/library?tab=apps') },
    {
      id: 'agentTypes',
      icon: Bot,
      label: t('palette.command.agentTypes'),
      run: go('/library?tab=agentTypes'),
    },
    { id: 'harnesses', icon: Plug, label: t('palette.command.harnesses'), run: go('/harnesses') },
    {
      id: 'addFloor',
      icon: Plus,
      label: t('palette.command.addFloor'),
      run: () => openDialog({ kind: 'addFloor' }),
    },
    {
      id: 'settings',
      icon: Settings,
      label: t('palette.command.settings'),
      run: () => openDialog({ kind: 'settings' }),
    },
    {
      id: 'themeLight',
      icon: Sun,
      label: t('palette.command.themeLight'),
      run: () => chooseTheme('light'),
    },
    {
      id: 'themeDark',
      icon: Moon,
      label: t('palette.command.themeDark'),
      run: () => chooseTheme('dark'),
    },
    {
      id: 'themeSystem',
      icon: Monitor,
      label: t('palette.command.themeSystem'),
      run: () => chooseTheme('system'),
    },
    ...LANGUAGES.filter((each) => each !== language).map((each) => ({
      id: `language-${each}`,
      icon: Languages,
      label: t('palette.command.language', { language: LANGUAGE_NAMES[each] }),
      run: () => {
        preferences.keep('language', each);
        chooseLanguage(each);
      },
    })),
  ];
}

/** The palette's commands as entries, how each item reads, and what can be done with it. */
export function usePaletteItems({ floor, memory, pin, chooseTheme }: Context) {
  const autonomy = useInjection(Autonomy);
  const selectors = useInjection(OfficeSelectors);
  const floorLeads = useInjection(FloorLeads);
  const repeats = useInjection(Repeats);
  const texts = useInjection(WrittenOutTexts);
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const navigate = useNavigate();
  const { run } = useInjection(OfficeStore);
  const { openDialog } = useDialogs();
  const commands = useCommands(floor, chooseTheme);
  const commandEntries = commands.map(
    (command): PaletteEntry<PaletteCommand> => ({
      kind: 'command',
      key: `command:${command.id}`,
      text: command.label,
      command,
    }),
  );
  const floorName = (floorId: string | undefined) => selectors.floorById(snapshot, floorId)?.name;
  const preset = (target: FloorView) =>
    target.autonomy?.preset ?? autonomy.presetOfRunMode(snapshot.settings.defaultRunMode);

  const view = (item: PaletteItem): ItemView => {
    switch (item.kind) {
      case 'command':
        return { icon: item.command.icon, title: item.text, detail: item.command.line };
      case 'task':
        return {
          icon: ClipboardList,
          title: item.text,
          detail: [
            t(stateWords(selectors.displayStateOf(snapshot, item.task))),
            floorName(item.task.floorId),
          ]
            .filter(Boolean)
            .join(' · '),
        };
      case 'automation':
        return {
          icon: Repeat2,
          title: item.text,
          detail: [
            floorName(item.task.floorId),
            item.task.repeat?.paused ? t('palette.automationPaused') : undefined,
          ]
            .filter(Boolean)
            .join(' · '),
        };
      case 'playbook':
        return {
          icon: ListChecks,
          title: item.text,
          detail: t('palette.playbookSteps', { count: item.playbook.steps.length }),
        };
      case 'person':
        return {
          icon: User,
          title: item.text,
          detail: [
            selectors.agentTypeById(snapshot, item.person.agentTypeId)?.title ??
              item.person.agentTypeId,
            floorName(item.person.floorId),
          ]
            .filter(Boolean)
            .join(' · '),
        };
      case 'floor':
        return { icon: Building2, title: item.text, detail: item.floor.path };
      case 'rule':
        return {
          icon: ScrollText,
          title: texts.writtenOut(item.text),
          detail: t(`palette.ruleKind.${item.rule.kind}`),
        };
      case 'file':
        return { icon: FileText, title: item.path, detail: floorName(item.floorId) };
      case 'newTask':
        return {
          icon: ClipboardPlus,
          title: t('palette.newTask', { text: item.text }),
          detail: t('palette.newTaskOn', {
            floor: item.floor.name,
            preset: t(`autonomy.${preset(item.floor)}`),
          }),
        };
    }
  };

  const pinAction = (key: string): PaletteAction => {
    const pinned = memory.pinned.includes(key);
    return {
      id: 'pin',
      label: t(pinned ? 'palette.action.unpin' : 'palette.action.pin'),
      icon: pinned ? PinOff : Pin,
      run: () => pin(key),
      stay: true,
    };
  };

  const ownActions = (item: PaletteItem): Actions => {
    switch (item.kind) {
      case 'command': {
        const { line } = item.command;
        return [
          {
            id: 'run',
            label: t('palette.action.run'),
            icon: item.command.icon,
            run: item.command.run,
            confirm: line !== undefined,
            line,
          },
        ];
      }
      case 'task': {
        const { task } = item;
        return [
          {
            id: 'open',
            label: t('palette.action.openRoom'),
            icon: ClipboardList,
            run: () => navigate(`/floors/${task.floorId}/tasks/${task.id}`),
          },
          {
            id: 'floor',
            label: t('palette.action.showOnFloor'),
            icon: Building2,
            run: () =>
              navigate(
                `/floors/${task.floorId}?${new URLSearchParams({ ...(task.staffId ? { person: task.staffId } : {}), task: task.id })}`,
              ),
          },
          ...(ACTIVE.has(task.status) && !task.desk
            ? [
                {
                  id: 'stop',
                  label: t('palette.action.stop'),
                  icon: Square,
                  confirm: true,
                  run: () => void run('tasks.stop', { taskId: task.id }),
                },
              ]
            : []),
        ];
      }
      case 'automation': {
        const { task } = item;
        return [
          {
            id: 'open',
            label: t('palette.action.openAutomations'),
            icon: Repeat2,
            run: () =>
              navigate(
                `/floors/${task.floorId}/tasks?${new URLSearchParams({ view: 'automations' })}`,
              ),
          },
          ...(repeats.canRunNow(task)
            ? [
                {
                  id: 'runNow',
                  label: t('repeat.runNow'),
                  icon: Play,
                  run: () => void run('tasks.repeatRunNow', { taskId: task.id }),
                },
              ]
            : []),
          {
            id: 'pause',
            label: task.repeat?.paused ? t('repeat.resume') : t('repeat.pause'),
            icon: task.repeat?.paused ? Play : Pause,
            run: () =>
              void run('tasks.repeatPause', { taskId: task.id, paused: !task.repeat?.paused }),
          },
        ];
      }
      case 'playbook':
        return [
          {
            id: 'open',
            label: t('palette.action.open'),
            icon: ListChecks,
            run: () => navigate('/library?tab=playbooks'),
          },
        ];
      case 'person': {
        const { person } = item;
        // The floor director takes work as a message at their desk, never as a new task.
        const director = floorLeads.isLead(snapshot, person);
        return [
          {
            id: 'open',
            label: t('palette.action.openCard'),
            icon: User,
            run: () =>
              navigate(`/floors/${person.floorId}?person=${encodeURIComponent(person.id)}`),
          },
          {
            id: 'give',
            label: director ? t('lead.message') : t('palette.action.giveTask'),
            icon: ClipboardPlus,
            run: () =>
              openDialog(
                director
                  ? { kind: 'messageDirector', staffId: person.id }
                  : { kind: 'newTask', floorId: person.floorId, staffId: person.id },
              ),
          },
          {
            id: 'edit',
            label: t('palette.action.edit'),
            icon: Pencil,
            run: () => openDialog({ kind: 'person', staffId: person.id }),
          },
        ];
      }
      case 'floor': {
        const id = item.floor.id;
        return [
          {
            id: 'open',
            label: t('palette.action.open'),
            icon: Users,
            run: () => navigate(`/floors/${id}`),
          },
          {
            id: 'newTask',
            label: t('palette.action.newTask'),
            icon: ClipboardPlus,
            run: () => openDialog({ kind: 'newTask', floorId: id }),
          },
          {
            id: 'tasks',
            label: t('palette.command.tasks'),
            icon: ClipboardList,
            run: () => navigate(`/floors/${id}/tasks`),
          },
          {
            id: 'files',
            label: t('palette.command.files'),
            icon: FolderOpen,
            run: () => navigate(`/floors/${id}/files`),
          },
          {
            id: 'rules',
            label: t('palette.command.rules'),
            icon: ScrollText,
            run: () => navigate('/library?tab=rules'),
          },
        ];
      }
      case 'rule': {
        // Rules live in the library now; with no floor yet, the office's first page asks for one.
        const target = item.rule.floorId ?? floor?.id;
        return [
          {
            id: 'open',
            label: t('palette.action.open'),
            icon: ScrollText,
            run: () => navigate(target ? '/library?tab=rules' : '/'),
          },
        ];
      }
      case 'file':
        return [
          {
            id: 'open',
            label: t('palette.action.open'),
            icon: FileText,
            run: () =>
              navigate(`/floors/${item.floorId}/files?${new URLSearchParams({ open: item.path })}`),
          },
        ];
      case 'newTask':
        return [
          {
            id: 'start',
            label: t('palette.action.start'),
            icon: ClipboardPlus,
            run: () => openDialog({ kind: 'newTask', floorId: item.floor.id, prompt: item.text }),
          },
        ];
    }
  };

  /** An item's actions, the one Enter does first; anything found can be pinned. */
  const actions = (item: PaletteItem): Actions =>
    item.kind === 'newTask' ? ownActions(item) : [...ownActions(item), pinAction(item.key)];

  return { commandEntries, view, actions };
}
