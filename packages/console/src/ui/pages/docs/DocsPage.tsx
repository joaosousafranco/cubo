import { useInjection } from '@jsfsi-core/ts-react';
import { LoaderCircle, SearchX } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';

import { SentenceRules } from '../../../domain/models/SentenceRules';
import { DocsService } from '../../../domain/services/docs-service/DocsService';
import { useSnapshot } from '../../app/OfficeHooks';
import { Button } from '../../components/primitives/button';
import { Card } from '../../components/primitives/card';
import { Input } from '../../components/primitives/input';
import { useDocsTexts } from '../../i18n/DocsTexts';
import { PageHeader } from '../PageHeader';
import { DOCS_SECTIONS, FIRST_STEPS, VIDEOS_ANCHOR } from './DocsCatalogue';
import { useDocsCopy } from './DocsCopy';
import { DocsSection } from './DocsSection';
import { DocsText } from './DocsText';
import { DocsVideos } from './DocsVideos';

const VIDEO_PREFIX = `${VIDEOS_ANCHOR}-`;

/** The anchors of every question, `<section>-<topic>`. */
const QUESTIONS = DOCS_SECTIONS.flatMap((section) =>
  section.topics.map((topic) => `${section.id}-${topic.id}`),
);

/**
 * The page that explains how Cubo works: first steps, a search, sections of questions and the videos. Its texts load
 * on their own when it opens, so it shows the loading state until the language shown has them.
 */
export function DocsPage() {
  const { t } = useTranslation();
  const texts = useDocsTexts();
  if (texts === 'ready') return <DocsContent />;
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center p-6">
      {texts === 'failed' ? (
        <p role="alert" className="flex flex-col items-center gap-3">
          {t('app.updated')}
          <a href={window.location.href} className="font-medium underline underline-offset-4">
            {t('app.reload')}
          </a>
        </p>
      ) : (
        <p role="status" className="flex items-center gap-2">
          <LoaderCircle className="size-4 animate-spin" />
          {t('app.loading')}
        </p>
      )}
    </div>
  );
}

function DocsContent() {
  const { t } = useTranslation();
  const service = useInjection(DocsService);
  const copy = useDocsCopy();
  const ruleChecks = useInjection(SentenceRules).inForce(useSnapshot());
  const { hash, key } = useLocation();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState('');
  const [playing, setPlaying] = useState({ id: '', autoplay: false });

  // A link to a question or a video opens it and brings it into view.
  useEffect(() => {
    const anchor = decodeURIComponent(hash.slice(1));
    if (QUESTIONS.includes(anchor)) setOpen(anchor);
    else if (anchor.startsWith(VIDEO_PREFIX))
      setPlaying({ id: anchor.slice(VIDEO_PREFIX.length), autoplay: false });
    if (anchor) document.getElementById(anchor)?.scrollIntoView?.({ block: 'start' });
  }, [hash, key]);

  const shown = useMemo(() => {
    const texts = DOCS_SECTIONS.flatMap((section) =>
      section.topics
        .filter((topic) => ruleChecks || !topic.sentenceRules)
        .map((topic) => ({
          anchor: `${section.id}-${topic.id}`,
          text: copy.searchable(copy.topic(section.id, topic)),
        })),
    );
    return new Set(
      texts.filter(({ text }) => service.matches(query, text)).map(({ anchor }) => anchor),
    );
  }, [copy, query, ruleChecks, service]);
  const searching = query.trim() !== '';
  const firstMatch = QUESTIONS.find((anchor) => shown.has(anchor)) ?? '';
  // While searching, the answer you chose stays open if it still matches; otherwise the first match opens.
  const current = shown.has(open) ? open : searching ? firstMatch : '';

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <PageHeader title={t('docs.title')} subtitle={t('docs.subtitle')} about={t('docs.about')} />
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-4 sm:p-6">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="docs-search" className="text-sm font-medium">
            {t('docs.searchLabel')}
          </label>
          <Input
            id="docs-search"
            type="search"
            value={query}
            placeholder={t('docs.searchPlaceholder')}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        {!searching && (
          <>
            <Card>
              <h2 className="text-base font-semibold">{t('docs.firstSteps.title')}</h2>
              <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-sm">
                {Array.from({ length: FIRST_STEPS }, (_, index) => copy.firstStep(index + 1)).map(
                  (step) => (
                    <li key={step}>
                      <DocsText copy={copy} text={step} />
                    </li>
                  ),
                )}
              </ol>
            </Card>
            <nav aria-label={t('docs.sectionsTitle')} className="flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm">
                <a href={`#${VIDEOS_ANCHOR}`}>{t('docs.videos.title')}</a>
              </Button>
              {DOCS_SECTIONS.map((section) => (
                <Button key={section.id} asChild variant="outline" size="sm">
                  <a href={`#${section.id}`}>{copy.sectionTitle(section.id)}</a>
                </Button>
              ))}
            </nav>
            <DocsVideos
              copy={copy}
              playing={playing.id}
              autoplay={playing.autoplay}
              onPlay={(id) => setPlaying({ id, autoplay: true })}
              onClose={() => setPlaying({ id: '', autoplay: false })}
            />
          </>
        )}
        {shown.size === 0 && (
          <Card className="items-center gap-3 text-center text-sm">
            <SearchX aria-hidden className="size-6 text-muted-foreground" />
            <p>{t('docs.noResults', { query: query.trim() })}</p>
            <Button type="button" variant="outline" size="sm" onClick={() => setQuery('')}>
              {t('docs.showAll')}
            </Button>
          </Card>
        )}
        {DOCS_SECTIONS.map((section) => (
          <DocsSection
            key={section.id}
            section={section}
            copy={copy}
            shown={shown}
            open={current}
            onOpen={setOpen}
          />
        ))}
      </div>
    </div>
  );
}
