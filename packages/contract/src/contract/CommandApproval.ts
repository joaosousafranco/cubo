import type { CommandName } from './Commands';

/**
 * Whether a command needs the paired console's key as well as the office's token:
 * - `key`: always. The command decides what an agent asked for, widens what agents may do, changes what runs or the
 *   standing instructions they follow, or acts as the person outside the permission desk.
 * - `key-when-sensitive`: only when its input does one of those things (`KEY_WHEN_SENSITIVE`). Creating work at the
 *   defaults, or renaming a person, needs the token alone.
 * - `plain`: never.
 *
 * Every command is listed, so a new command does not compile until someone has said which it is.
 */
export type CommandApprovalClass = 'key' | 'key-when-sensitive' | 'plain';

export const COMMAND_APPROVAL: { readonly [N in CommandName]: CommandApprovalClass } = {
  'floors.open': 'plain',
  'floors.rename': 'plain',
  'floors.move': 'plain',
  'floors.setStaffing': 'plain',
  'floors.setLibraryInProject': 'plain',
  'floors.close': 'key-when-sensitive',
  'floors.hireLead': 'plain',
  'floors.interview': 'plain',
  'floors.proposeTeam': 'plain',
  'floors.setUp': 'key',
  'floors.skipInterview': 'plain',
  'floors.setAutonomy': 'key',
  'floors.setTypeDial': 'key',
  'departments.add': 'plain',
  'departments.update': 'plain',
  'departments.remove': 'plain',
  'staff.hire': 'plain',
  'staff.update': 'key-when-sensitive',
  'staff.fire': 'plain',
  'staff.fireLounge': 'plain',
  'agentTypes.create': 'key',
  'agentTypes.update': 'key',
  'agentTypes.remove': 'plain',
  'agentTypes.copy': 'key',
  'agentTypes.saveManifest': 'key',
  'agentTypes.setModel': 'plain',
  'agentTypes.folder': 'plain',
  'skills.add': 'key',
  'skills.update': 'key',
  'skills.remove': 'plain',
  'skills.copy': 'key',
  'skills.text': 'plain',
  'skills.file': 'plain',
  'skills.folder': 'plain',
  'skills.suggest': 'plain',
  'playbooks.add': 'key',
  'playbooks.update': 'key',
  'playbooks.remove': 'plain',
  'notebook.add': 'key',
  'notebook.update': 'key',
  'notebook.keep': 'key',
  'notebook.drop': 'plain',
  'notebook.export': 'plain',
  'spec.addCapability': 'key',
  'spec.updateCapability': 'key',
  'spec.removeCapability': 'plain',
  'spec.keep': 'key',
  'spec.addRequirement': 'key',
  'spec.updateRequirement': 'key',
  'spec.removeRequirement': 'plain',
  'libraryProposals.keep': 'key',
  'libraryProposals.drop': 'plain',
  'scripts.keep': 'key',
  'scripts.update': 'key',
  'scripts.setScope': 'key',
  'scripts.drop': 'plain',
  'scripts.remove': 'plain',
  // Runs the catalogue's programs to read their versions.
  'tools.check': 'key',
  // Each is the person's answer to what an agent asked for, so only the paired console gives it: an agent can read the
  // office's token, and must not approve, turn down or allow again a proposal, its own included.
  'toolProposals.approve': 'key',
  'toolProposals.skip': 'key',
  'toolProposals.decline': 'key',
  'tools.allowAgain': 'key',
  // Starts a workshop where an agent writes the app: no command list is set here.
  'apps.create': 'plain',
  'apps.change': 'plain',
  'apps.inspect': 'plain',
  'apps.install': 'key',
  'apps.reinstall': 'key',
  'apps.grant': 'key',
  'apps.remove': 'plain',
  'apps.setGlobal': 'key',
  'apps.copy': 'key',
  'apps.setOnWall': 'plain',
  'apps.run': 'key',
  'apps.ask': 'plain',
  'apps.page': 'plain',
  'apps.state': 'plain',
  'designs.pages': 'plain',
  'designs.vote': 'plain',
  'designs.feedback': 'plain',
  'designs.remove': 'plain',
  'designs.export': 'plain',
  'visitors.look': 'plain',
  'visitors.moveIn': 'plain',
  'speech.prepare': 'plain',
  'speech.transcribe': 'plain',
  'skillSources.add': 'key',
  'skillSources.update': 'key',
  'skillSources.sync': 'plain',
  'skillSources.remove': 'plain',
  'skillSources.browse': 'plain',
  'skillSources.install': 'key',
  'harnesses.create': 'key',
  'harnesses.update': 'key',
  'harnesses.setEnvironment': 'key',
  'harnesses.setTierMap': 'plain',
  'harnesses.setCompaction': 'key',
  'harnesses.remove': 'plain',
  'harnesses.probe': 'plain',
  'harnesses.authenticate': 'plain',
  'harnesses.signIns': 'plain',
  'harnesses.signOut': 'plain',
  'preferences.set': 'plain',
  'settings.update': 'key',
  'tasks.create': 'key-when-sensitive',
  'tasks.check': 'plain',
  'tasks.cancelStart': 'plain',
  'tasks.send': 'plain',
  'tasks.unqueue': 'plain',
  'tasks.answer': 'key',
  'tasks.stop': 'plain',
  'tasks.repeatPause': 'plain',
  'tasks.repeatStop': 'plain',
  'tasks.repeatRunNow': 'plain',
  'automations.create': 'key-when-sensitive',
  'automations.update': 'key',
  'tasks.interrupt': 'plain',
  'tasks.steer': 'plain',
  'tasks.startFresh': 'key',
  'tasks.restart': 'plain',
  'tasks.prioritise': 'plain',
  'tasks.close': 'plain',
  'tasks.ship': 'key',
  'tasks.keep': 'key',
  'tasks.playbookMoveOn': 'key',
  'tasks.playbookSendBack': 'plain',
  'tasks.drop': 'plain',
  'tasks.keepAttempt': 'key',
  'tasks.rewindPreview': 'plain',
  'tasks.rewind': 'plain',
  'reviews.follow': 'plain',
  'tasks.setRunMode': 'key',
  'tasks.setFinishOnItsOwn': 'key',
  'tasks.setModel': 'plain',
  'tasks.setEffort': 'plain',
  // Hands the file to the system's opener, so a file an agent wrote could run.
  'files.open': 'key',
  'files.create': 'key',
  'files.write': 'key',
  'files.rename': 'key',
  'files.remove': 'key',
  'files.commit': 'key',
  'terminals.open': 'plain',
  'terminals.write': 'key',
  'terminals.resize': 'plain',
  'terminals.close': 'plain',
  'browser.open': 'plain',
  'browser.navigate': 'plain',
  'browser.back': 'plain',
  'browser.forward': 'plain',
  'browser.reload': 'plain',
  'browser.close': 'plain',
  'rules.add': 'key',
  'rules.update': 'key',
  'rules.allowCard': 'key',
  'rules.accept': 'key',
  'rules.remove': 'key',
  'connectors.add': 'key',
  'connectors.update': 'key',
  'connectors.signIn': 'key',
  'eventSources.create': 'key',
  'eventSources.newSecret': 'key',
  'eventSources.setSigning': 'key',
  'eventSources.remove': 'key',
  'eventSources.resume': 'key',
  'eventSources.test': 'key',
  'eventSources.history': 'key',
  'connectors.refresh': 'plain',
  'connectors.remove': 'key',
  'chats.start': 'plain',
  'chats.send': 'plain',
  'chats.stop': 'plain',
  'chats.delete': 'plain',
  'workshops.start': 'plain',
  'workshops.send': 'plain',
  'workshops.stop': 'plain',
  'workshops.answer': 'plain',
  'workshops.save': 'key',
  'workshops.close': 'plain',
  'notices.markRead': 'plain',
  'notices.markAllRead': 'plain',
  'notices.clearRead': 'plain',
};

/** The run modes that let agents act without asking first: a command that sets one needs the paired console. */
const LOOSER_RUN_MODES: readonly string[] = ['streamlined', 'yolo'];

const hasText = (value: unknown): boolean => typeof value === 'string' && value.trim() !== '';

/** A task or automation that runs under a looser run mode, lets the office accept its work, or has a command to run. */
const looserWork = (input: object): boolean => {
  const runMode: unknown = Reflect.get(input, 'runMode');
  return (
    (typeof runMode === 'string' && LOOSER_RUN_MODES.includes(runMode)) ||
    Reflect.get(input, 'finishOnItsOwn') === true ||
    hasText(Reflect.get(input, 'check'))
  );
};

/**
 * What makes the input of each `key-when-sensitive` command need the paired console. The input is the raw body, which
 * may be anything: a predicate reads only what it needs.
 */
export const KEY_WHEN_SENSITIVE: { readonly [name: string]: (input: object) => boolean } = {
  'tasks.create': looserWork,
  // An automation that starts on events from a program on this computer acts without the user at the keyboard.
  'automations.create': (input) =>
    looserWork(input) ||
    (typeof Reflect.get(input, 'onEvent') === 'object' && Reflect.get(input, 'onEvent') !== null),
  // Deleting the floor's folder cannot be undone.
  'floors.close': (input) => Reflect.get(input, 'deleteFolder') === true,
  // A person's notes go into their instructions. Their type needs no key: hiring and creating a task for a type reach the same.
  'staff.update': (input) => Reflect.get(input, 'notes') !== undefined,
};
