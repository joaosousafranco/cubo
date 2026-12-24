import { Link } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { Button } from '../../components/primitives/button';

/** Copies the address of one question or video, so it can be shared. */
export function CopyLinkButton({ anchor, title }: { anchor: string; title: string }) {
  const { t } = useTranslation();
  const copy = () => {
    const { origin, pathname } = window.location;
    void navigator.clipboard
      .writeText(`${origin}${pathname}#${anchor}`)
      .then(() => toast.success(t('docs.linkCopied')));
  };
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      aria-label={t('docs.copyLinkTo', { title })}
      onClick={copy}
    >
      <Link />
      {t('docs.copyLink')}
    </Button>
  );
}
