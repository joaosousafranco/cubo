import { Accordion } from '../../components/primitives/accordion';
import { Card } from '../../components/primitives/card';
import type { DocsSection as Section } from './DocsCatalogue';
import type { DocsCopy } from './DocsCopy';
import { DocsTopic } from './DocsTopic';

/** A section of the page: its title, and the questions of it that answer the search. */
export function DocsSection({
  section,
  copy,
  shown,
  open,
  onOpen,
}: {
  section: Section;
  copy: DocsCopy;
  shown: ReadonlySet<string>;
  open: string;
  onOpen: (anchor: string) => void;
}) {
  const topics = section.topics.filter((topic) => shown.has(`${section.id}-${topic.id}`));
  if (topics.length === 0) return null;
  const Icon = section.icon;
  return (
    <Card id={section.id} className="scroll-mt-4 gap-2">
      <h2 className="flex items-center gap-2 text-base font-semibold">
        <Icon aria-hidden className="size-4 text-muted-foreground" />
        {copy.sectionTitle(section.id)}
      </h2>
      <Accordion type="single" collapsible value={open} onValueChange={onOpen}>
        {topics.map((topic) => (
          <DocsTopic
            key={topic.id}
            anchor={`${section.id}-${topic.id}`}
            copy={copy}
            topic={copy.topic(section.id, topic)}
          />
        ))}
      </Accordion>
    </Card>
  );
}
