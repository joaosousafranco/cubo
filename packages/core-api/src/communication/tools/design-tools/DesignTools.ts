import { MAX_OPTIONS, MAX_SCREENS, MAX_SLIDES } from '@cubo/contract/kernel/Designs';
import { Fail, isFailure, Ok } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { Design } from '../../../domain/models/Design';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { DesignRules } from '../../../domain/models/DesignRules';
import { InvalidDesignFailure } from '../../../domain/models/InvalidDesignFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StillScreens } from '../../../domain/models/StillScreens';
import type { DesignFailure } from '../../../domain/services/design-studio/DesignStudio';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { DesignStudio } from '../../../domain/services/design-studio/DesignStudio';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../../../domain/services/task-journal/TaskJournal';
import { type OfficeTool, ToolRefusal } from '../office-tool/OfficeTool';
import { ToolFamily } from '../tool-family/ToolFamily';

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

/** The tools a task's agent draws mock-ups and slide decks for the user with. */
@Injectable()
export class DesignTools extends ToolFamily {
  constructor(
    private readonly studio: DesignStudio,
    private readonly journal: TaskJournal,
    private readonly designRules: DesignRules,
    private readonly stillScreens: StillScreens,
  ) {
    super();
  }

  tools(): OfficeTool[] {
    return [
      this.define({
        name: 'mockup_draw',
        description:
          'Draws a mock-up of screens for the user to see in the side pane, before the work is built. Offer several ' +
          `options (at most ${MAX_OPTIONS}, lettered A, B, C…) when the way to go is open: the user votes for one, and ` +
          `their pick comes back to you as a message. Each option has one or more screens (at most ${MAX_SCREENS}). ` +
          `${PAGE_RULES} Pass designId to draw an earlier mock-up again: that asks for a new vote.`,
        input: z.object({
          designId: z
            .string()
            .optional()
            .describe('The mock-up to draw again; leave it out for a new one.'),
          title: z.string().describe('What it shows, in a few words.'),
          options: z
            .array(
              z.object({
                label: z
                  .string()
                  .optional()
                  .describe('A short name for this way to go; its letter when left out.'),
                summary: z.string().optional().describe('What sets it apart, in a sentence.'),
                screens: z.array(z.object(page)),
              }),
            )
            .describe('One option to show a single direction, several to let the user choose.'),
        }),
        run: async ({ taskId }, input) => {
          const [design, failure] = await this.studio.drawMockup(taskId, input);
          if (failure) return Fail(this.refusal(failure));
          const vote =
            design.options.length > 1
              ? ' The user can vote for one option; wait for their pick.'
              : '';
          return Ok(`${this.drawn(design, 'Mock-up')}${vote}${this.still(design)}`);
        },
      }),
      this.define({
        name: 'deck_draw',
        description:
          'Draws a slide deck for the user to read in the side pane: a plan, an analysis, a report. Each slide is a page ' +
          `at 16:9 (draw it for 1280×720), at most ${MAX_SLIDES}, with speaker notes if they help. A slide can point to a ` +
          `mock-up of the floor (mockup_draw, designs_list): the user opens it from the slide. ${PAGE_RULES} Pass designId ` +
          'to draw an earlier deck again.',
        input: z.object({
          designId: z
            .string()
            .optional()
            .describe('The deck to draw again; leave it out for a new one.'),
          title: z.string().describe('The deck’s title.'),
          slides: z.array(
            z.object({
              ...page,
              notes: z.string().optional().describe('What to say over the slide.'),
              mockup: z
                .object({
                  designId: z.string().describe('The mock-up’s id.'),
                  option: z
                    .number()
                    .int()
                    .min(1)
                    .optional()
                    .describe('Which option it shows, from 1.'),
                  screen: z
                    .number()
                    .int()
                    .min(1)
                    .optional()
                    .describe('Which screen of that option, from 1.'),
                })
                .optional()
                .describe('The mock-up the slide is about.'),
            }),
          ),
        }),
        run: async ({ taskId }, input) => {
          const [design, failure] = await this.studio.drawDeck(taskId, input);
          return failure ? Fail(this.refusal(failure)) : Ok(this.drawn(design, 'Deck'));
        },
      }),
      this.define({
        name: 'designs_list',
        description:
          "The floor's mock-ups and decks: id, who drew it, its options or slides, and the option the user picked.",
        input: z.object({}),
        run: async ({ taskId }) => {
          const task = this.journal.get(taskId);
          return task
            ? Ok(this.designRules.describeDesigns(this.studio.list(task.floorId)))
            : Fail(new ToolRefusal('This task is gone.'));
        },
      }),
      this.define({
        name: 'design_read',
        description:
          'One mock-up or deck of the floor with the HTML of every page: to change it, or to build what it shows.',
        input: z.object({ designId: z.string() }),
        run: async ({ taskId }, { designId }) => {
          const task = this.journal.get(taskId);
          const [design] = this.studio.get(designId);
          return design && design.floorId === task?.floorId
            ? Ok(this.designRules.describeDesign(design))
            : Fail(new ToolRefusal(`No design ${designId} on this floor.`));
        },
      }),
    ];
  }

  private refusal(failure: DesignFailure): ToolRefusal {
    return new ToolRefusal(
      isFailure(InvalidDesignFailure)(failure)
        ? `Not drawn: ${failure.message}`
        : 'Not drawn: the office could not keep it.',
    );
  }

  private drawn(design: Design, what: string): string {
    return (
      `${what} "${design.title}" drawn as ${design.id}, version ${design.version}. The user sees it in the side pane ` +
      `under your name. Draw it again with designId "${design.id}" to change it.`
    );
  }

  /** Asks for the screens of a mock-up that are still pictures to be drawn again, working. */
  private still(design: Design): string {
    const screens = this.stillScreens.stillScreens(design);
    return screens.length === 0
      ? ''
      : ` These screens are still pictures, with no script, handler or screen link, so nothing answers the user's clicks: ` +
          `${screens.join(', ')}. Draw it again with designId "${design.id}" with them working: what they show as a ` +
          'control does what it would do, with an inline script.';
  }
}
