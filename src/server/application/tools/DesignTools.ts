import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { z } from 'zod';

import { MAX_OPTIONS, MAX_SCREENS, MAX_SLIDES } from '#shared/kernel/Designs';

import { type Design, describeDesign, describeDesigns } from '../../domain/models/design/Design';
import { InvalidDesignFailure } from '../../domain/models/design/failures/InvalidDesignFailure';
import { stillScreens } from '../../domain/models/design/StillScreens';
import type { DesignFailure, DesignStudio } from '../../domain/services/designs/DesignStudio';
import type { TaskJournal } from '../../domain/services/tasks/TaskJournal';
import { defineTool, type OfficeTool, ToolRefusal } from './OfficeTool';

/** How a page is drawn, as every drawing tool tells the agent. */
const PAGE_RULES =
  'Each page is one self-contained HTML document, inline CSS and inline SVG only: it shows in a sandbox that loads ' +
  'nothing from the network (no external scripts, styles, fonts or images; use data: URLs). Inline scripts and forms ' +
  'run. A mock-up is a working page, not a picture: every control it shows does what it would do (adding, ticking, ' +
  'editing, deleting, filtering, tabs, menus, dialogs, empty and error states), hover with :hover rather than a class, ' +
  'with an inline script keeping the state, so the user tries the experience by using it. In a mock-up, an element ' +
  'with data-screen="2" (a screen number from 1, id or title) or a link to #screen-2 opens that screen of its option. ' +
  'Use real content from the task, not placeholder text.';

const page = {
  title: z.string().describe('A short name for it.'),
  html: z.string().describe('The whole page: a self-contained HTML document.'),
};

const refusal = (failure: DesignFailure) =>
  new ToolRefusal(
    failure instanceof InvalidDesignFailure
      ? `Not drawn: ${failure.message}`
      : 'Not drawn: the office could not keep it.',
  );

const drawn = (design: Design, what: string) =>
  `${what} "${design.title}" drawn as ${design.id}, version ${design.version}. The user sees it in the side pane under ` +
  `your name. Draw it again with designId "${design.id}" to change it.`;

/** Asks for the screens of a mock-up that are still pictures to be drawn again, working. */
const still = (design: Design) => {
  const screens = stillScreens(design);
  return screens.length === 0
    ? ''
    : ` These screens are still pictures, with no script, handler or screen link, so nothing answers the user's clicks: ` +
        `${screens.join(', ')}. Draw it again with designId "${design.id}" with them working: what they show as a ` +
        'control does what it would do, with an inline script.';
};

/** The tools a task's agent draws mock-ups and slide decks for the user with. */
export function designTools(
  studio: Pick<DesignStudio, 'drawMockup' | 'drawDeck' | 'list' | 'get'>,
  journal: Pick<TaskJournal, 'get'>,
): OfficeTool[] {
  return [
    defineTool({
      name: 'mockup_draw',
      description:
        'Draws a mock-up of screens for the user to see in the side pane, before the work is built. Offer several ' +
        `options (at most ${MAX_OPTIONS}, lettered A, B, C…) when the way to go is open: the user votes for one, and ` +
        `their pick comes back to you as a message. Each option has one or more screens (at most ${MAX_SCREENS}). ` +
        `${PAGE_RULES} Pass designId to draw an earlier mock-up again: that asks for a new vote.`,
      input: z.object({
        designId: z.string().optional().describe('The mock-up to draw again; leave it out for a new one.'),
        title: z.string().describe('What it shows, in a few words.'),
        options: z
          .array(
            z.object({
              label: z.string().optional().describe('A short name for this way to go; its letter when left out.'),
              summary: z.string().optional().describe('What sets it apart, in a sentence.'),
              screens: z.array(z.object(page)),
            }),
          )
          .describe('One option to show a single direction, several to let the user choose.'),
      }),
      run: async ({ taskId }, input) => {
        const [design, failure] = await studio.drawMockup(taskId, input);
        if (failure) return Fail(refusal(failure));
        const vote = design.options.length > 1 ? ' The user can vote for one option; wait for their pick.' : '';
        return Ok(`${drawn(design, 'Mock-up')}${vote}${still(design)}`);
      },
    }),
    defineTool({
      name: 'deck_draw',
      description:
        'Draws a slide deck for the user to read in the side pane: a plan, an analysis, a report. Each slide is a page ' +
        `at 16:9 (draw it for 1280×720), at most ${MAX_SLIDES}, with speaker notes if they help. A slide can point to a ` +
        `mock-up of the floor (mockup_draw, designs_list): the user opens it from the slide. ${PAGE_RULES} Pass designId ` +
        'to draw an earlier deck again.',
      input: z.object({
        designId: z.string().optional().describe('The deck to draw again; leave it out for a new one.'),
        title: z.string().describe('The deck’s title.'),
        slides: z.array(
          z.object({
            ...page,
            notes: z.string().optional().describe('What to say over the slide.'),
            mockup: z
              .object({
                designId: z.string().describe('The mock-up’s id.'),
                option: z.number().int().min(1).optional().describe('Which option it shows, from 1.'),
                screen: z.number().int().min(1).optional().describe('Which screen of that option, from 1.'),
              })
              .optional()
              .describe('The mock-up the slide is about.'),
          }),
        ),
      }),
      run: async ({ taskId }, input) => {
        const [design, failure] = await studio.drawDeck(taskId, input);
        return failure ? Fail(refusal(failure)) : Ok(drawn(design, 'Deck'));
      },
    }),
    defineTool({
      name: 'designs_list',
      description:
        "The floor's mock-ups and decks: id, who drew it, its options or slides, and the option the user picked.",
      input: z.object({}),
      run: async ({ taskId }) => {
        const task = journal.get(taskId);
        return task ? Ok(describeDesigns(studio.list(task.floorId))) : Fail(new ToolRefusal('This task is gone.'));
      },
    }),
    defineTool({
      name: 'design_read',
      description:
        'One mock-up or deck of the floor with the HTML of every page: to change it, or to build what it shows.',
      input: z.object({ designId: z.string() }),
      run: async ({ taskId }, { designId }) => {
        const task = journal.get(taskId);
        const [design] = studio.get(designId);
        return design && design.floorId === task?.floorId
          ? Ok(describeDesign(design))
          : Fail(new ToolRefusal(`No design ${designId} on this floor.`));
      },
    }),
  ];
}
