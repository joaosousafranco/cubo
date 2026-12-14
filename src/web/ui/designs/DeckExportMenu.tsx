import { Download, FileText, Globe, Loader2, Presentation } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { DesignView } from '#shared/contract/OfficeSnapshot';
import type { ExportFormat } from '#shared/kernel/Designs';

import { saveFile } from '../../adapters/FileDownload';
import { exportLanguage, readDesignFile } from '../../domain/models/Designs';
import { useCommand } from '../app/OfficeHooks';
import { Button } from '../components/primitives/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../components/primitives/dropdown-menu';

const FORMATS = [
  { format: 'pptx', icon: Presentation },
  { format: 'pdf', icon: FileText },
  { format: 'html', icon: Globe },
] as const satisfies readonly { format: ExportFormat; icon: unknown }[];

/**
 * Saves the deck as a file: slides for a presentation program (a picture of each slide, with its notes), a PDF, or one
 * web page that plays it and carries the mock-ups its slides point to.
 */
export function DeckExportMenu({ design }: { design: DesignView }) {
  const { t, i18n } = useTranslation();
  const run = useCommand();
  const [busy, setBusy] = useState(false);
  const save = async (format: ExportFormat) => {
    setBusy(true);
    const [answer] = await run('designs.export', {
      designId: design.id,
      format,
      language: exportLanguage(i18n.language),
    });
    setBusy(false);
    const file = readDesignFile(answer);
    if (file) saveFile(file);
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline" disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : <Download />}
          {t(busy ? 'designs.exporting' : 'designs.export')}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {FORMATS.map(({ format, icon: Icon }) => (
          <DropdownMenuItem key={format} onSelect={() => void save(format)}>
            <Icon />
            {t(`designs.exportAs.${format}`)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
