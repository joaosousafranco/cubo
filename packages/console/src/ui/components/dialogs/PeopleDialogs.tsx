import type { Look } from '@cubo/contract/kernel/Look';
import { Looks } from '@cubo/contract/kernel/Looks';
import { useInjection } from '@jsfsi-core/ts-react';
import { Shuffle } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { z } from 'zod';
import { FloorLeads } from '../../../domain/models/FloorLeads';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { useDrawer } from '../../app/useDrawer';
import { AttachButton, AttachmentChips } from '../attachments/AttachmentChips';
import { useAttachments } from '../attachments/useAttachments';
import { tellStartFailures } from '../failures/startFailures';
import { EffortPicker } from '../models/EffortPicker';
import { ModelPicker } from '../models/ModelPicker';
import { Avatar } from '../people/Avatar';
import { LookEditor } from '../people/LookEditor';
import { Badge } from '../primitives/badge';
import { Button } from '../primitives/button';
import { Input } from '../primitives/input';
import { NativeSelect } from '../primitives/select';
import { Textarea } from '../primitives/textarea';
import { Field, FormDialog } from './FormDialog';

const created = z.object({ id: z.string() });

export function HireDialog({ floorId, departmentId }: { floorId: string; departmentId: string }) {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const drawer = useDrawer();
  const snapshot = useSnapshot();
  const department = selectors
    .floorById(snapshot, floorId)
    ?.departments.find((d) => d.id === departmentId);
  const [name, setName] = useState('');
  const [agentTypeId, setAgentTypeId] = useState(
    department?.defaultAgentTypeId ?? selectors.listedTypes(snapshot, floorId)[0]?.id ?? '',
  );
  const [model, setModel] = useState('');
  const [effort, setEffort] = useState('');
  if (!department) return null;
  const harness = selectors.harnessById(
    snapshot,
    selectors.agentTypeById(snapshot, agentTypeId)?.harnessId,
  );

  const hire = async () => {
    const [person, failure] = await run('staff.hire', {
      floorId,
      departmentId,
      agentTypeId,
      ...(name.trim() ? { name: name.trim() } : {}),
      ...(model.trim() ? { modelId: model.trim() } : {}),
      ...(effort.trim() ? { effort: effort.trim() } : {}),
    });
    if (failure) return false;
    const parsed = created.safeParse(person);
    if (parsed.success) drawer.open({ staffId: parsed.data.id });
    return true;
  };

  return (
    <FormDialog
      title={t('dialogs.hire.title', { department: department.name })}
      submitLabel={t('dialogs.hire.confirm')}
      canSubmit={agentTypeId !== ''}
      onSubmit={hire}
    >
      <Field label={t('dialogs.hire.agentType')} htmlFor="hire-type">
        <NativeSelect
          id="hire-type"
          value={agentTypeId}
          onChange={(event) => setAgentTypeId(event.target.value)}
        >
          {selectors.listedTypes(snapshot, floorId).map((type) => (
            <option key={type.id} value={type.id}>
              {type.title}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <TypeSummary agentTypeId={agentTypeId} />
      <Field label={t('dialogs.hire.name')} htmlFor="hire-name">
        <Input
          id="hire-name"
          value={name}
          placeholder={t('dialogs.hire.namePlaceholder')}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>
      <Field label={t('models.label')} htmlFor="hire-model">
        <ModelPicker
          id="hire-model"
          value={model}
          onChange={setModel}
          harness={harness}
          defaultLabel={t('models.typeDefault')}
        />
      </Field>
      <Field label={t('efforts.label')} htmlFor="hire-effort" hint={t('efforts.hint')}>
        <EffortPicker
          id="hire-effort"
          value={effort}
          onChange={setEffort}
          harness={harness}
          defaultLabel={t('efforts.typeDefault')}
        />
      </Field>
    </FormDialog>
  );
}

/**
 * Hires the floor's director: the office's own floor director type, in a department of their own, seated at the head desk
 * until fired.
 */
export function HireDirectorDialog({ floorId }: { floorId: string }) {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const drawer = useDrawer();
  const snapshot = useSnapshot();
  const floor = selectors.floorById(snapshot, floorId);
  if (!floor) return null;

  const hire = async () => {
    const [person, failure] = await run('floors.hireLead', { floorId });
    if (failure) return false;
    const parsed = created.safeParse(person);
    if (parsed.success) drawer.open({ staffId: parsed.data.id });
    return true;
  };

  return (
    <FormDialog
      title={t('dialogs.hireDirector.title', { floor: floor.name })}
      description={t('dialogs.hireDirector.about')}
      submitLabel={t('dialogs.hireDirector.confirm')}
      onSubmit={hire}
    />
  );
}

/**
 * A message for the floor's director: the text and its attachments, nothing of a new task. The office takes it to their
 * desk, where they pass it on to a lead or start a task for it.
 */
export function MessageDirectorDialog({ staffId, prompt }: { staffId: string; prompt?: string }) {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const office = useInjection(OfficeStore);
  const snapshot = useSnapshot();
  const person = selectors.personById(snapshot, staffId);
  const [text, setText] = useState(prompt ?? '');
  const box = useRef<HTMLTextAreaElement>(null);
  const draft = useAttachments(text, setText, box);
  if (!person) return null;

  const send = async () => {
    void office
      .startTask({
        floorId: person.floorId,
        prompt: text,
        target: { kind: 'person', staffId: person.id },
        ...(draft.attachments.length > 0 ? { attachments: [...draft.attachments] } : {}),
      })
      .then((result) => tellStartFailures(result, t));
    return true;
  };

  return (
    <FormDialog
      title={t('dialogs.messageDirector.title', { name: person.name })}
      description={t('dialogs.messageDirector.about')}
      submitLabel={t('dialogs.messageDirector.send')}
      canSubmit={text.trim().length > 0}
      onSubmit={send}
    >
      <Field label={t('dialogs.messageDirector.message')} htmlFor="director-message">
        <div className="flex flex-col gap-2" onDrop={draft.onDrop} onDragOver={draft.onDragOver}>
          <div className="flex items-start gap-2">
            <Textarea
              id="director-message"
              ref={box}
              value={text}
              onChange={(event) => setText(event.target.value)}
              onPaste={draft.onPaste}
              className="min-h-24"
              autoFocus
            />
            <AttachButton draft={draft} />
          </div>
          <AttachmentChips draft={draft} />
        </div>
      </Field>
    </FormDialog>
  );
}

/** What a new hire of the type is for, and the library's skills they will use. */
function TypeSummary({ agentTypeId }: { agentTypeId: string }) {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const type = selectors.agentTypeById(snapshot, agentTypeId);
  if (!type) return null;
  const skills = (type.skills ?? []).flatMap((id) =>
    snapshot.skills.filter((skill) => skill.id === id),
  );
  return (
    <div className="-mt-2 flex flex-col gap-2 rounded-md border bg-muted/40 p-3 text-xs">
      {type.description && <p className="text-muted-foreground">{type.description}</p>}
      {skills.length === 0 ? (
        <p className="text-muted-foreground">{t('dialogs.hire.noSkills')}</p>
      ) : (
        <ul aria-label={t('dialogs.hire.skills')} className="flex flex-wrap items-center gap-1.5">
          <li className="font-medium">{t('dialogs.hire.skills')}</li>
          {skills.map((skill) => (
            <li key={skill.id}>
              <Badge variant="secondary" title={skill.description}>
                {skill.id}
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function PersonDialog({ staffId }: { staffId: string }) {
  const looks = useInjection(Looks);
  const selectors = useInjection(OfficeSelectors);
  const floorLeads = useInjection(FloorLeads);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const snapshot = useSnapshot();
  const person = selectors.personById(snapshot, staffId);
  const [name, setName] = useState(person?.name ?? '');
  const [departmentId, setDepartmentId] = useState(person?.departmentId ?? '');
  const [agentTypeId, setAgentTypeId] = useState(person?.agentTypeId ?? '');
  const [notes, setNotes] = useState(person?.notes ?? '');
  const [model, setModel] = useState(person?.modelId ?? '');
  const [effort, setEffort] = useState(person?.effort ?? '');
  const [look, setLook] = useState<Look | undefined>(person?.look);
  const [shuffles, setShuffles] = useState(0);
  if (!person || !look) return null;
  const harness = selectors.harnessById(
    snapshot,
    selectors.agentTypeById(snapshot, agentTypeId)?.harnessId,
  );
  const departments = selectors.floorById(snapshot, person.floorId)?.departments ?? [];
  // The floor director stays in their office, of their type, until fired: both show, and neither is offered or sent.
  const director = floorLeads.isLead(snapshot, person);

  const shuffle = () => {
    setLook(looks.lookFromSeed(`${person.id}:${shuffles + 1}:${Date.now()}`));
    setShuffles(shuffles + 1);
  };

  return (
    <FormDialog
      title={t('dialogs.person.title', { name: person.name })}
      submitLabel={t('dialogs.save')}
      canSubmit={name.trim().length > 0}
      onSubmit={async () => {
        const modelChange =
          model.trim() === (person.modelId ?? '') ? {} : { modelId: model.trim() || null };
        const effortChange =
          effort.trim() === (person.effort ?? '') ? {} : { effort: effort.trim() || null };
        const [, failure] = await run('staff.update', {
          staffId,
          name,
          ...(director ? {} : { departmentId, agentTypeId }),
          notes,
          look,
          ...modelChange,
          ...effortChange,
        });
        return !failure;
      }}
    >
      <div className="flex items-start gap-4">
        <div className="flex flex-col items-center gap-2">
          <Avatar look={look} name={name || person.name} size={72} />
          <Button type="button" variant="outline" size="sm" onClick={shuffle}>
            <Shuffle />
            {t('dialogs.person.shuffle')}
          </Button>
        </div>
        <div className="min-w-0 flex-1">
          <LookEditor look={look} onChange={setLook} />
        </div>
      </div>
      <Field label={t('dialogs.person.name')} htmlFor="person-name">
        <Input id="person-name" value={name} onChange={(event) => setName(event.target.value)} />
      </Field>
      {director ? (
        <div className="grid grid-cols-2 gap-4">
          <Field label={t('dialogs.person.department')} htmlFor="person-department">
            <Input
              id="person-department"
              readOnly
              value={departments.find((department) => department.id === departmentId)?.name ?? ''}
            />
          </Field>
          <Field label={t('dialogs.person.agentType')} htmlFor="person-type">
            <Input
              id="person-type"
              readOnly
              value={selectors.agentTypeById(snapshot, agentTypeId)?.title ?? agentTypeId}
            />
          </Field>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4">
          <Field label={t('dialogs.person.department')} htmlFor="person-department">
            <NativeSelect
              id="person-department"
              value={departmentId}
              onChange={(event) => setDepartmentId(event.target.value)}
            >
              {departments.map((department) => (
                <option key={department.id} value={department.id}>
                  {department.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={t('dialogs.person.agentType')} htmlFor="person-type">
            <NativeSelect
              id="person-type"
              value={agentTypeId}
              onChange={(event) => setAgentTypeId(event.target.value)}
            >
              {selectors.listedTypes(snapshot, person.floorId).map((type) => (
                <option key={type.id} value={type.id}>
                  {type.title}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
      )}
      <Field label={t('models.label')} htmlFor="person-model" hint={t('dialogs.person.modelHint')}>
        <ModelPicker
          id="person-model"
          value={model}
          onChange={setModel}
          harness={harness}
          defaultLabel={t('models.harnessDefault')}
        />
      </Field>
      <Field label={t('efforts.label')} htmlFor="person-effort" hint={t('efforts.hint')}>
        <EffortPicker
          id="person-effort"
          value={effort}
          onChange={setEffort}
          harness={harness}
          defaultLabel={t('efforts.harnessDefault')}
        />
      </Field>
      <Field label={t('dialogs.person.notes')} htmlFor="person-notes">
        <Textarea
          id="person-notes"
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
        />
      </Field>
    </FormDialog>
  );
}

export function FireDialog({ staffId }: { staffId: string }) {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const drawer = useDrawer();
  const snapshot = useSnapshot();
  const person = selectors.personById(snapshot, staffId);
  if (!person) return null;
  const open = selectors.openTasksOf(snapshot, staffId).length;
  return (
    <FormDialog
      title={t('dialogs.fire.title', { name: person.name })}
      description={
        open > 0 ? t('dialogs.fire.tasks', { count: open }) : t('dialogs.fire.description')
      }
      submitLabel={t('dialogs.fire.confirm')}
      destructive
      onSubmit={async () => {
        const [, failure] = await run('staff.fire', { staffId });
        if (!failure) drawer.close();
        return !failure;
      }}
    />
  );
}

/** Closing a task whose person was hired for it alone (they leave with it) or that works in its own copy (deleted with it): this asks first. */
export function CloseTaskDialog({ taskId }: { taskId: string }) {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const snapshot = useSnapshot();
  const task = selectors.taskById(snapshot, taskId);
  const person = selectors.personById(snapshot, task?.staffId);
  // The floor director's desk never closes by hand.
  if (!task || task.desk) return null;
  // The same rule as the close that opened this: the person leaves by their own type, as the office removes them.
  const leaves = person && selectors.hereForOneTask(snapshot, person);
  const description = [
    leaves ? t('dialogs.closeTask.description', { name: person.name }) : '',
    task.copy ? t('dialogs.closeTask.copy') : '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <FormDialog
      title={t('dialogs.closeTask.title', { task: task.title })}
      description={description}
      submitLabel={t('dialogs.closeTask.confirm')}
      destructive
      onSubmit={async () => {
        const [, failure] = await run('tasks.close', { taskId });
        return !failure;
      }}
    />
  );
}

const loungeFiring = z.object({ kept: z.array(z.string()) });

/** Fires the people of a floor's lounge as the dialog shows them; anyone who got work meanwhile stays, and is named. */
export function FireLoungeDialog({ floorId }: { floorId: string }) {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const snapshot = useSnapshot();
  const [shown] = useState(() => selectors.loungeOf(snapshot, floorId));
  const stopped = shown.filter(
    (person) => selectors.openTasksOf(snapshot, person.id).length > 0,
  ).length;
  const count = shown.length;
  return (
    <FormDialog
      title={t('dialogs.fireLounge.title', { count })}
      description={t('dialogs.fireLounge.lead')}
      submitLabel={t('dialogs.fireLounge.submit', { count })}
      destructive
      canSubmit={count > 0}
      onSubmit={async () => {
        const [value, failure] = await run('staff.fireLounge', {
          floorId,
          staffIds: shown.map((person) => person.id),
        });
        const kept = loungeFiring.safeParse(value);
        if (kept.success && kept.data.kept.length > 0) {
          const names = kept.data.kept
            .map((id) => shown.find((person) => person.id === id)?.name ?? id)
            .join(', ');
          toast.info(t('dialogs.fireLounge.kept', { names }));
        }
        return !failure;
      }}
    >
      <p className="text-sm">
        {t('dialogs.fireLounge.who', { names: shown.map((person) => person.name).join(', ') })}
      </p>
      {stopped > 0 && (
        <p className="text-sm text-muted-foreground">
          {t('dialogs.fireLounge.stopped', { count: stopped })}
        </p>
      )}
      <p className="text-sm text-muted-foreground">{t('dialogs.fireLounge.stays')}</p>
    </FormDialog>
  );
}
