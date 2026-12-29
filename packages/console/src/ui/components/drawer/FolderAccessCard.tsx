import type { PermissionRequestView } from '@cubo/contract/contract/OfficeSnapshot';
import { ACCESS_OPTIONS, type FolderAccessQuestion } from '@cubo/contract/kernel/FolderAccess';
import { AlertTriangle, Check, Copy, FolderLock } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '../primitives/button';
import { singlePress } from './singlePress';

/** The office's own answers, by option id, as the reader's language names them. */
const OPTION_KEYS = {
  [ACCESS_OPTIONS.retry]: 'drawer.access.option.retry',
  [ACCESS_OPTIONS.leaveOut]: 'drawer.access.option.leaveOut',
  [ACCESS_OPTIONS.inPlace]: 'drawer.access.option.inPlace',
  [ACCESS_OPTIONS.cancel]: 'drawer.access.option.cancel',
} as const;

const isOfficeOption = (id: string): id is keyof typeof OPTION_KEYS =>
  Object.hasOwn(OPTION_KEYS, id);

/**
 * The office may not read some paths of the floor's folder and the task waits: which paths, how the reader gives the
 * access back on their system (the office never changes it), and what to do now.
 */
export function FolderAccessCard({
  request,
  access,
  personName,
  review,
  onAnswer,
}: {
  request: PermissionRequestView;
  access: FolderAccessQuestion;
  personName: string;
  /** What the rule reviewer said of the request, where it was checked. */
  review?: ReactNode;
  onAnswer: (optionId: string) => void;
}) {
  const { t } = useTranslation();
  const write = access.need === 'write';
  const heading = t(write ? 'drawer.access.headingWrite' : 'drawer.access.heading', {
    name: personName,
  });
  return (
    <section
      key={request.id}
      aria-label={heading}
      className="flex flex-col gap-3 rounded-xl border-2 border-warning bg-warning/10 p-4"
    >
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <FolderLock className="size-4" />
        {heading}
      </h3>
      <p className="text-sm">
        {t(write ? 'drawer.access.introWrite' : 'drawer.access.intro', { folder: access.folder })}
      </p>
      {review}
      <ul
        aria-label={t(write ? 'drawer.access.pathsWrite' : 'drawer.access.paths')}
        className="max-h-48 overflow-auto rounded-md bg-background p-2 font-mono text-xs"
      >
        {access.paths.map((path) => (
          <li key={path} className="break-all">
            {path}
          </li>
        ))}
        {access.more > 0 && (
          <li className="font-sans text-muted-foreground">
            {t('drawer.access.more', { count: access.more })}
          </li>
        )}
      </ul>
      <p className="text-sm">{t(`drawer.access.${write ? 'fixWrite' : 'fix'}.${access.system}`)}</p>
      {access.fix && <FixCommand command={access.fix} />}
      {access.fix && access.shared && <SharedFixWarning folder={access.shared} />}
      <div className="flex flex-wrap gap-2">
        {request.options.map((option) => (
          <Button
            key={option.id}
            size="sm"
            variant={option.id === ACCESS_OPTIONS.retry ? 'default' : 'outline'}
            {...singlePress(() => onAnswer(option.id))}
          >
            {isOfficeOption(option.id) ? t(OPTION_KEYS[option.id]) : option.name}
          </Button>
        ))}
      </div>
    </section>
  );
}

/**
 * The fix covers the folder the refused paths share, not each of them: it changes the owner and permissions of all it
 * holds, so the reader is told so before they run it, and how to change less.
 */
export function SharedFixWarning({ folder }: { folder: string }) {
  const { t } = useTranslation();
  const title = t('drawer.access.shared.title');
  return (
    <div
      role="note"
      aria-label={title}
      className="flex items-start gap-2 rounded-md border border-warning bg-background p-2 text-sm"
    >
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
      <p>
        <span className="font-semibold">{title}. </span>
        {t('drawer.access.shared.body', { folder })}
      </p>
    </div>
  );
}

/** The command that gives the access back, to copy into a terminal. */
export function FixCommand({ command }: { command: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const copy = () =>
    void navigator.clipboard.writeText(command).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  return (
    <div className="flex items-start gap-2 rounded-md bg-background p-2">
      <pre className="min-w-0 flex-1 overflow-auto font-mono text-xs whitespace-pre-wrap break-all">
        {command}
      </pre>
      <Button size="sm" variant="ghost" onClick={copy} aria-label={t('drawer.access.copy')}>
        {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
        {copied ? t('drawer.access.copied') : t('drawer.access.copy')}
      </Button>
    </div>
  );
}
