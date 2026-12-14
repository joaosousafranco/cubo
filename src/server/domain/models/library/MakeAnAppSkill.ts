import { APP_HOW_TO } from '../app/App';
import type { BuiltInSkill } from './BuiltInSkills';

/** How to make an app for a floor: its APP.md, its page and its commands, put on the floor with `apps_install`. */
export const MAKE_AN_APP_SKILL: BuiltInSkill = {
  id: 'make-an-app',
  types: ['software-engineer', 'tech-lead'],
  text: [
    '---',
    'name: make-an-app',
    'description: "Make an app for the floor: a page with live state, commands that run the project\'s own shell ' +
      'commands, and a lead for what needs judgment. Write its APP.md and page with your own tools, then put it on the ' +
      'floor with the office tool apps_install."',
    '---',
    '',
    '# Make an app',
    '',
    "An app lives on the floor's wall. Its commands run the project's own shell commands with no model; what a state " +
      'command prints is its live state, which its page shows. Work that needs judgment goes to its lead.',
    '',
    '## Steps',
    '',
    ...APP_HOW_TO,
    '',
    'For an app on every floor, the user asks for a global app: write it in the folder the brief names, not in the ' +
      'project, and call `apps_install` with `global: true`.',
    '',
    '## Keep it small',
    '',
    '- A few commands the user runs often: a report, a check, a refresh.',
    '- A page that reads the state at a glance, with a button per command.',
    '- No network on the page: draw everything from the state.',
  ].join('\n'),
};
