import { Clapperboard } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { Card } from '../../components/primitives/card';
import { DOCS_OVERVIEW_VIDEO, DOCS_VIDEO_GROUPS, VIDEOS_ANCHOR } from './DocsCatalogue';
import type { DocsCopy } from './DocsCopy';
import { DocsVideoTile } from './DocsVideoTile';

/** The videos: the overview, then a walkthrough for each area, one player open at a time. */
export function DocsVideos({
  copy,
  playing,
  autoplay,
  onPlay,
  onClose,
}: {
  copy: DocsCopy;
  playing: string;
  autoplay: boolean;
  onPlay: (id: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const tile = (id: string, label?: string) => ({
    copy,
    label,
    playing: playing === id,
    autoplay,
    onPlay: () => onPlay(id),
    onClose,
  });
  return (
    <Card id={VIDEOS_ANCHOR} className="scroll-mt-4">
      <div>
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <Clapperboard aria-hidden className="size-4 text-muted-foreground" />
          {t('docs.videos.title')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('docs.videos.subtitle')}</p>
      </div>
      <ul className="grid gap-4 sm:grid-cols-2">
        <DocsVideoTile video={DOCS_OVERVIEW_VIDEO} {...tile(DOCS_OVERVIEW_VIDEO.id)} />
        {DOCS_VIDEO_GROUPS.flatMap((group) =>
          group.videos.map((video) => (
            <DocsVideoTile
              key={video.id}
              video={video}
              {...tile(video.id, copy.sectionTitle(group.section))}
            />
          )),
        )}
      </ul>
    </Card>
  );
}
