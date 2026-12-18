import { type FormEvent, type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '../primitives/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../primitives/dialog';
import { useDialogs } from './DialogsContext';

type FormDialogProps = {
  readonly title: string;
  readonly description?: string;
  readonly submitLabel: string;
  readonly destructive?: boolean;
  readonly canSubmit?: boolean;
  readonly wide?: boolean;
  /** Does the work; the dialog closes when it reports success. */
  readonly onSubmit: () => Promise<boolean>;
  readonly children?: ReactNode;
};

export function FormDialog({
  title,
  description,
  submitLabel,
  destructive,
  canSubmit = true,
  wide,
  onSubmit,
  children,
}: FormDialogProps) {
  const { t } = useTranslation();
  const { closeDialog } = useDialogs();
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    const done = await onSubmit();
    setBusy(false);
    if (done) closeDialog();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && closeDialog()}>
      <DialogContent className={wide ? 'sm:max-w-2xl' : undefined} aria-describedby={undefined}>
        <form onSubmit={submit} className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description && <DialogDescription>{description}</DialogDescription>}
          </DialogHeader>
          {children}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={closeDialog}>
              {t('dialogs.cancel')}
            </Button>
            <Button
              type="submit"
              variant={destructive ? 'destructive' : 'default'}
              disabled={!canSubmit || busy}
            >
              {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function Field({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={htmlFor} className="text-sm font-medium">
        {label}
      </label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
