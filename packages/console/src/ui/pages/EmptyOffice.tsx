import { FolderPlus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useDialogs } from '../components/dialogs/DialogsContext';
import { Button } from '../components/primitives/button';

export function EmptyOffice() {
  const { t } = useTranslation();
  const { openDialog } = useDialogs();
  return (
    <div className="grid h-full place-items-center p-8">
      <div className="flex max-w-xl flex-col items-center gap-6 text-center">
        <svg viewBox="0 0 240 150" className="w-64" aria-hidden>
          <path
            d="M120 10 230 65 120 120 10 65z"
            fill="var(--scene-floor)"
            stroke="var(--primary)"
            strokeOpacity={0.4}
          />
          <path d="M10 65 120 10v-0 0" stroke="var(--primary)" />
          <path d="M10 65v-30L120-20v30z" fill="var(--scene-wall)" transform="translate(0 30)" />
          <path
            d="M120 10V-20l110 55v30z"
            fill="var(--scene-wall)"
            opacity={0.8}
            transform="translate(0 30)"
          />
          <path d="M98 70l22-11 22 11-22 11z" fill="var(--scene-desk)" />
          <path d="M98 70v8l22 11v-8zM142 70v8l-22 11v-8z" fill="var(--scene-desk-side)" />
          <circle cx="120" cy="52" r="8" fill="var(--primary)" />
          <path d="M108 66a12 9 0 0 1 24 0z" fill="var(--primary)" opacity={0.8} />
        </svg>
        <h1 className="text-3xl font-semibold">{t('empty.title')}</h1>
        <p className="text-muted-foreground">{t('empty.body')}</p>
        <Button size="lg" onClick={() => openDialog({ kind: 'addFloor' })}>
          <FolderPlus />
          {t('empty.action')}
        </Button>
      </div>
    </div>
  );
}
