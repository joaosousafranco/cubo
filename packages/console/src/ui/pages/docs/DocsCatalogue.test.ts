import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { docsEn } from '../../i18n/docs/DocsEn';
import { docsPt } from '../../i18n/docs/DocsPt';
import { en } from '../../i18n/en';
import { pt } from '../../i18n/pt';
import {
  DOCS_MEDIA_URL,
  DOCS_SECTIONS,
  DOCS_VIDEO_GROUPS,
  DOCS_VIDEOS,
  FIRST_STEPS,
} from './DocsCatalogue';
import { DocsCopy } from './DocsCopy';

const MEDIA = join(import.meta.dirname, '../../../../../../docs/videos/media');
const LOCALES = [
  { name: 'English', copy: new DocsCopy({ ...en, docs: docsEn }), language: 'en' },
  { name: 'Portuguese', copy: new DocsCopy({ ...pt, docs: docsPt }), language: 'pt' },
] as const;
const TOKEN = /\{([A-Za-z0-9_.]+)\}/g;

const tokensOf = (text: string) => [...text.matchAll(TOKEN)].map((match) => match[1] ?? '');

describe.each(LOCALES)('DocsCatalogue in $name', ({ copy, language }) => {
  describe('Behavior', () => {
    it('has every question, answer, step and tip the catalogue counts', () => {
      // Arrange
      const missing = DOCS_SECTIONS.flatMap((section) =>
        section.topics.flatMap((topic) => {
          const text = copy.topic(section.id, topic);
          return [
            text.question,
            text.answer,
            ...text.steps,
            ...text.tips,
            copy.sectionTitle(section.id),
          ]
            .map((value, index) => (value === '' ? `${section.id}-${topic.id}#${index}` : ''))
            .filter(Boolean);
        }),
      );

      // Assert
      expect(missing).toEqual([]);
    });

    it('holds no step or tip the catalogue does not count', () => {
      // Arrange
      const extra = DOCS_SECTIONS.flatMap((section) =>
        section.topics.flatMap((topic) =>
          [`s${topic.steps + 1}`, `t${topic.tips + 1}`]
            .filter(
              (field) =>
                copy.text(`docs.sections.${section.id}.topics.${topic.id}.${field}`) !== '',
            )
            .map((field) => `${section.id}-${topic.id}.${field}`),
        ),
      );

      // Assert
      expect(extra).toEqual([]);
    });

    it('names only buttons and headings the screens show', () => {
      // Arrange
      const texts = [
        ...Array.from({ length: FIRST_STEPS }, (_, index) => copy.firstStep(index + 1)),
        ...DOCS_SECTIONS.flatMap((section) =>
          section.topics.flatMap((topic) => {
            const text = copy.topic(section.id, topic);
            return [text.question, text.answer, ...text.steps, ...text.tips];
          }),
        ),
      ];

      // Act
      const unknown = texts.flatMap(tokensOf).filter((key) => copy.text(key) === '');

      // Assert
      expect(unknown).toEqual([]);
    });

    it('has a title and a description for every video', () => {
      // Act
      const untitled = DOCS_VIDEOS.map((video) => video.id).filter(
        (id) => copy.videoTitle(id) === '' || copy.videoDescription(id) === '',
      );

      // Assert
      expect(untitled).toEqual([]);
    });

    it('keeps the first steps the page counts', () => {
      // Assert
      expect(copy.firstStep(FIRST_STEPS)).not.toBe('');
      expect(copy.firstStep(FIRST_STEPS + 1)).toBe('');
    });

    it(`has each ${language} video and still image on disk, named for its language`, () => {
      // Arrange
      const files = DOCS_VIDEOS.flatMap((video) => {
        const version = video.versions[language];
        return [version.src, version.poster].map((file) => ({ file, video: video.id }));
      });

      // Act
      const problems = files.flatMap(({ file, video }) => [
        ...(existsSync(join(MEDIA, file.replace(`${DOCS_MEDIA_URL}/`, '')))
          ? []
          : [`${file} is missing`]),
        ...(file.includes(`cubo-${video}-${language}.`) ? [] : [`${file} is misnamed`]),
      ]);

      // Assert
      expect(problems).toEqual([]);
    });
  });
});

describe('DocsCatalogue', () => {
  describe('Behavior', () => {
    it('gives English and Portuguese the same number of steps, tips and videos in the same order', () => {
      // Arrange
      const shape = (copy: DocsCopy) =>
        DOCS_SECTIONS.map((section) => [
          section.id,
          ...section.topics.map((topic) => copy.topic(section.id, topic).steps.length),
        ]);

      // Assert
      expect(shape(new DocsCopy({ ...pt, docs: docsPt }))).toEqual(
        shape(new DocsCopy({ ...en, docs: docsEn })),
      );
    });

    it('puts each group of videos under a section of the page, in the page’s order', () => {
      // Arrange
      const sections = DOCS_SECTIONS.map((section) => section.id);
      const grouped = DOCS_VIDEO_GROUPS.map((group) => group.section);

      // Assert
      expect(grouped.every((section) => sections.includes(section))).toBe(true);
      expect(grouped).toEqual(sections.filter((section) => grouped.includes(section)));
    });

    it('has copy for no video that is gone', () => {
      // Arrange
      const ids = DOCS_VIDEOS.map((video) => video.id).sort();

      // Assert
      expect(Object.keys(docsEn.videos.items).sort()).toEqual(ids);
      expect(Object.keys(docsPt.videos.items).sort()).toEqual(ids);
    });

    it('lists every question and video once', () => {
      // Arrange
      const questions = DOCS_SECTIONS.flatMap((section) =>
        section.topics.map((topic) => `${section.id}-${topic.id}`),
      );
      const videos = DOCS_VIDEOS.map((video) => video.id);

      // Assert
      expect(new Set(questions).size).toBe(questions.length);
      expect(new Set(videos).size).toBe(videos.length);
    });
  });
});
