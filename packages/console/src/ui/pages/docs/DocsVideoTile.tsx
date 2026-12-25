import { useInjection } from '@jsfsi-core/ts-react';
import { ExternalLink, Play, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import type { DocsVideo } from '../../../domain/models/DocsVideo';
import { DocsService } from '../../../domain/services/docs-service/DocsService';
import { Button } from '../../components/primitives/button';
import { CopyLinkButton } from './CopyLinkButton';
import { VIDEOS_ANCHOR } from './DocsCatalogue';
import type { DocsCopy } from './DocsCopy';

/** One video: its still image until it is chosen, then the player, in the recording of the console's language. */
export function DocsVideoTile({
  video,
  copy,
  label,
  playing,
  autoplay,
  onPlay,
  onClose,
}: {
  video: DocsVideo;
  copy: DocsCopy;
  label?: string;
  playing: boolean;
  autoplay: boolean;
  onPlay: () => void;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const version = useInjection(DocsService).pickVersion(video, i18n.language);
  const title = copy.videoTitle(video.id);
  const anchor = `${VIDEOS_ANCHOR}-${video.id}`;
  return (
    <li id={anchor} className="flex scroll-mt-4 flex-col gap-2">
      {playing ? (
        // biome-ignore lint/a11y/useMediaCaption: the captions are burned into the picture and the voice-over narrates the same steps, so there is no separate track
        <video
          key={version.src}
          className="aspect-video w-full rounded-lg border bg-black"
          src={version.src}
          poster={version.poster}
          controls
          preload="none"
          autoPlay={autoplay}
          playsInline
          aria-label={title}
        />
      ) : (
        <button
          type="button"
          onClick={onPlay}
          aria-label={t('docs.videos.watch', { title })}
          className="group relative aspect-video w-full overflow-hidden rounded-lg border bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <img
            src={version.poster}
            alt=""
            loading="lazy"
            className="size-full object-cover transition-transform group-hover:scale-[1.02]"
          />
          <span className="absolute inset-0 flex items-center justify-center bg-black/20">
            <span className="flex size-12 items-center justify-center rounded-full bg-background/90 text-foreground shadow-md">
              <Play aria-hidden className="size-5" />
            </span>
          </span>
        </button>
      )}
      <div>
        {label && <p className="text-xs font-medium text-muted-foreground">{label}</p>}
        <h3 className="text-sm font-semibold">{title}</h3>
        <p className="text-sm text-muted-foreground">
          {copy.videoDescription(video.id)} ·{' '}
          {t('docs.videos.minutes', { minutes: version.minutes })}
        </p>
      </div>
      {playing && (
        <div className="flex flex-wrap gap-1">
          <Button asChild variant="ghost" size="sm">
            <a href={version.src} target="_blank" rel="noreferrer">
              <ExternalLink />
              {t('docs.videos.open')}
            </a>
          </Button>
          <CopyLinkButton anchor={anchor} title={title} />
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            <X />
            {t('docs.videos.close')}
          </Button>
        </div>
      )}
    </li>
  );
}
