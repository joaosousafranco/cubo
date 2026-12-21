import { DEPARTMENT_COLORS, type DepartmentColor } from '@cubo/contract/kernel/DepartmentColor';
import { useInjection } from '@jsfsi-core/ts-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { PreferencesService } from '../../../domain/services/preferences-service/PreferencesService';
import { useSnapshot } from '../../app/OfficeHooks';
import { DEPARTMENT_HEX } from '../../pages/floor/DepartmentPalette';
import { Input } from '../primitives/input';
import { NativeSelect } from '../primitives/select';
import { Switch } from '../primitives/switch';
import { cn } from '../primitives/utils';
import { Field, FormDialog } from './FormDialog';

export function RenameFloorDialog({ floorId }: { floorId: string }) {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const floor = selectors.floorById(useSnapshot(), floorId);
  const [name, setName] = useState(floor?.name ?? '');
  if (!floor) return null;
  return (
    <FormDialog
      title={t('dialogs.renameFloor.title')}
      submitLabel={t('dialogs.save')}
      canSubmit={name.trim().length > 0}
      onSubmit={async () => !(await run('floors.rename', { floorId, name }))[1]}
    >
      <Field label={t('dialogs.addFloor.name')} htmlFor="rename-floor">
        <Input
          id="rename-floor"
          value={name}
          onChange={(event) => setName(event.target.value)}
          autoFocus
        />
      </Field>
    </FormDialog>
  );
}

/**
 * A floor's own settings: for now, whether the office also writes the floor's library into the project for agents run
 * outside it. Off by default; switching it off takes back out only what the office wrote.
 */
export function FloorSettingsDialog({ floorId }: { floorId: string }) {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const floor = selectors.floorById(useSnapshot(), floorId);
  const [libraryInProject, setLibraryInProject] = useState(floor?.libraryInProject === true);
  if (!floor) return null;
  return (
    <FormDialog
      title={t('dialogs.floorSettings.title', { name: floor.name })}
      submitLabel={t('dialogs.save')}
      onSubmit={async () =>
        !(await run('floors.setLibraryInProject', { floorId, on: libraryInProject }))[1]
      }
    >
      <div className="flex items-start gap-2">
        <Switch
          id="floor-library-in-project"
          checked={libraryInProject}
          onCheckedChange={setLibraryInProject}
          aria-describedby="floor-library-in-project-hint"
        />
        <div className="grid gap-1">
          <label htmlFor="floor-library-in-project" className="text-sm font-medium">
            {t('dialogs.floorSettings.libraryInProject')}
          </label>
          <p id="floor-library-in-project-hint" className="text-xs text-muted-foreground">
            {t('dialogs.floorSettings.libraryInProjectHint')}
          </p>
        </div>
      </div>
    </FormDialog>
  );
}

/**
 * Closing a floor: what leaves with it (its folder, people and open tasks, and who is stopped mid-work), and a switch to
 * delete the folder from disk as well, worktrees included.
 */
export function CloseFloorDialog({ floorId }: { floorId: string }) {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const navigate = useNavigate();
  const snapshot = useSnapshot();
  const floor = selectors.floorById(snapshot, floorId);
  const [deleteFolder, setDeleteFolder] = useState(false);
  if (!floor) return null;
  const people = snapshot.staff.filter((member) => member.floorId === floorId).length;
  const tasks = snapshot.tasks.filter(
    (task) => task.floorId === floorId && task.status !== 'closed',
  ).length;
  const { working } = selectors.floorActivity(snapshot, floorId);
  return (
    <FormDialog
      title={t('dialogs.closeFloor.title', { name: floor.name })}
      description={t('dialogs.closeFloor.description')}
      submitLabel={t(
        deleteFolder ? 'dialogs.closeFloor.confirmDelete' : 'dialogs.closeFloor.confirm',
      )}
      destructive
      onSubmit={async () => {
        const [, failure] = await run('floors.close', {
          floorId,
          ...(deleteFolder ? { deleteFolder } : {}),
        });
        if (!failure) void navigate('/');
        return !failure;
      }}
    >
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">{t('dialogs.closeFloor.folder')}</dt>
        <dd className="truncate font-mono text-xs leading-5">{floor.path}</dd>
        <dt className="text-muted-foreground">{t('dialogs.closeFloor.people')}</dt>
        <dd>{people}</dd>
        <dt className="text-muted-foreground">{t('dialogs.closeFloor.tasks')}</dt>
        <dd>{tasks}</dd>
      </dl>
      {working > 0 && (
        <p className="text-sm text-warning">
          {t('dialogs.closeFloor.working', { count: working })}
        </p>
      )}
      <div className="flex items-start gap-2">
        <Switch id="close-floor-delete" checked={deleteFolder} onCheckedChange={setDeleteFolder} />
        <label htmlFor="close-floor-delete" className="text-sm">
          {t('dialogs.closeFloor.deleteFolder')}
        </label>
      </div>
      {deleteFolder && (
        <p className="text-sm text-destructive">
          {t('dialogs.closeFloor.deleteWarning', {
            path: floor.path,
            worktrees: floor.git ? t('dialogs.closeFloor.andWorktrees') : '',
          })}
        </p>
      )}
    </FormDialog>
  );
}

export function DepartmentDialog({
  floorId,
  departmentId,
}: {
  floorId: string;
  departmentId?: string;
}) {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const preferences = useInjection(PreferencesService);
  const snapshot = useSnapshot();
  const department = selectors
    .floorById(snapshot, floorId)
    ?.departments.find((d) => d.id === departmentId);
  const [name, setName] = useState(department?.name ?? '');
  const [color, setColor] = useState<DepartmentColor | undefined>(department?.color);
  const [defaultAgentTypeId, setDefaultAgentTypeId] = useState(
    department?.defaultAgentTypeId ?? '',
  );

  const save = async () => {
    const picked = color ? { color } : {};
    const [, failure] = department
      ? await run('departments.update', {
          floorId,
          departmentId: department.id,
          name,
          ...picked,
          defaultAgentTypeId: defaultAgentTypeId || null,
        })
      : await run('departments.add', {
          floorId,
          name,
          ...picked,
          ...(defaultAgentTypeId ? { defaultAgentTypeId } : {}),
        });
    // The scene draws no room for a department nobody sits in yet: the board shows it at once.
    if (!failure && !department && preferences.kept('floorLook') !== 'board')
      toast.success(t('dialogs.department.addedSeeBoard'));
    return !failure;
  };

  return (
    <FormDialog
      title={department ? t('dialogs.department.editTitle') : t('dialogs.department.addTitle')}
      submitLabel={department ? t('dialogs.save') : t('dialogs.create')}
      canSubmit={name.trim().length > 0}
      onSubmit={save}
    >
      <Field label={t('dialogs.department.name')} htmlFor="department-name">
        <Input
          id="department-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          autoFocus
        />
      </Field>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">{t('dialogs.department.color')}</legend>
        <div className="flex flex-wrap gap-2">
          {DEPARTMENT_COLORS.map((option) => (
            <button
              key={option}
              type="button"
              aria-label={option}
              aria-pressed={color === option}
              onClick={() => setColor(option)}
              className={cn(
                'size-7 cursor-pointer rounded-full ring-offset-2 ring-offset-background',
                color === option && 'ring-2 ring-ring',
              )}
              style={{ background: DEPARTMENT_HEX[option] }}
            />
          ))}
        </div>
      </fieldset>
      <Field label={t('dialogs.department.defaultAgentType')} htmlFor="department-type">
        <NativeSelect
          id="department-type"
          value={defaultAgentTypeId}
          onChange={(event) => setDefaultAgentTypeId(event.target.value)}
        >
          <option value="">{t('dialogs.department.none')}</option>
          {selectors.listedTypes(snapshot, floorId).map((type) => (
            <option key={type.id} value={type.id}>
              {type.title}
            </option>
          ))}
        </NativeSelect>
      </Field>
    </FormDialog>
  );
}

export function RemoveDepartmentDialog({
  floorId,
  departmentId,
}: {
  floorId: string;
  departmentId: string;
}) {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const snapshot = useSnapshot();
  const floor = selectors.floorById(snapshot, floorId);
  const department = floor?.departments.find((d) => d.id === departmentId);
  const others = floor?.departments.filter((d) => d.id !== departmentId) ?? [];
  const people = snapshot.staff.filter((person) => person.departmentId === departmentId).length;
  const [moveTo, setMoveTo] = useState(others[0]?.id ?? '');
  if (!department) return null;
  return (
    <FormDialog
      title={t('dialogs.removeDepartment.title', { name: department.name })}
      description={t('dialogs.removeDepartment.description')}
      submitLabel={t('dialogs.removeDepartment.confirm')}
      destructive
      canSubmit={people === 0 || others.length > 0}
      onSubmit={async () =>
        !(
          await run('departments.remove', {
            floorId,
            departmentId,
            ...(people > 0 ? { moveTo } : {}),
          })
        )[1]
      }
    >
      {people > 0 &&
        (others.length > 0 ? (
          <Field
            label={t('dialogs.removeDepartment.moveTo', { count: people })}
            htmlFor="department-move-to"
            hint={t('dialogs.removeDepartment.moveToHint')}
          >
            <NativeSelect
              id="department-move-to"
              value={moveTo}
              onChange={(event) => setMoveTo(event.target.value)}
            >
              {others.map((other) => (
                <option key={other.id} value={other.id}>
                  {other.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
        ) : (
          <p role="alert" className="text-sm text-destructive">
            {t('dialogs.removeDepartment.noOther')}
          </p>
        ))}
    </FormDialog>
  );
}
