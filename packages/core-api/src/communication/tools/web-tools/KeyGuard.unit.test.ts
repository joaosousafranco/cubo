// @vitest-environment jsdom
import { HOLD_MS, HOLD_STEPS, KeyGuard, type KeyTarget } from './KeyGuard';

const guard = new KeyGuard();

type Listener = (event: unknown) => void;
let listeners: Map<string, Listener>;
let added: number;
let said: string[];

/** Runs the function a script calls, with what it calls it with, and keeps what that listens with. */
const run = (script: string) => {
  const [, command, says] = /\)\((\{.*\}), ("\w+")\)$/.exec(script)!;
  guard.inPage(JSON.parse(command!), JSON.parse(says!));
};

/** A key event as the browser makes it, sent to the listeners; says whether it was cancelled. */
function key(type: string, target: unknown, { trusted = true, at = performance.now() } = {}) {
  let cancelled = false;
  let stopped = false;
  listeners.get(type)?.({
    type,
    isTrusted: trusted,
    timeStamp: at,
    composedPath: () => [target],
    preventDefault: () => {
      cancelled = true;
    },
    stopImmediatePropagation: () => {
      stopped = true;
    },
  });
  expect(stopped).toBe(cancelled);
  return cancelled ? 'held' : 'passed';
}

/** Makes an element known to the world, as a read of it does, and gives its name. */
function known(element: Element, name: string): KeyTarget {
  const names: WeakMap<Element, string> = Reflect.get(globalThis, 'cuboKnown') ?? new WeakMap();
  Reflect.set(globalThis, 'cuboKnown', names);
  names.set(element, name);
  return { identity: name };
}

beforeEach(() => {
  vi.useFakeTimers();
  listeners = new Map();
  added = 0;
  said = [];
  vi.spyOn(window, 'addEventListener').mockImplementation((type, listener, capture) => {
    expect(capture).toBe(true);
    added += 1;
    listeners.set(type, listener as unknown as Listener);
  });
  document.body.innerHTML = '<div id="dialog"><button id="inner">Delete</button></div>';
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'cuboKeys');
  Reflect.deleteProperty(globalThis, 'cuboKnown');
  Reflect.deleteProperty(globalThis, 'cuboSaid');
});

const dialog = () => document.querySelector('#dialog')!;
const inner = () => document.querySelector('#inner')!;

/** Arms a hold on the top frame, and hears what it says. */
function armed(target: KeyTarget) {
  const hold = guard.hold(target);
  Reflect.set(globalThis, 'cuboSaid', (text: string) => {
    said.push(text);
    hold.heard(text);
  });
  const scripts = hold.scripts();
  run(scripts.top);
  return { ...hold, frames: scripts };
}

describe('KeyGuard', () => {
  it('sends its page function whole, so it runs on its own', () => {
    // Act
    new Function(guard.atStart)();

    // Assert
    expect([...listeners.keys()]).toEqual([
      'keydown',
      'keypress',
      'beforeinput',
      'textInput',
      'keyup',
    ]);
  });

  it('listens at the start of a document, and holds nothing until armed', () => {
    // Act
    run(guard.atStart);

    // Assert
    expect([[...listeners.keys()], key('keydown', inner())]).toEqual([
      ['keydown', 'keypress', 'beforeinput', 'textInput', 'keyup'],
      'passed',
    ]);
  });

  it('lets a key reach exactly the approved element, and says it was seen to', () => {
    // Arrange
    const hold = armed(known(inner(), 'one'));

    // Act
    const events = [
      key('keydown', inner()),
      key('keypress', inner()),
      key('beforeinput', inner()),
      key('keyup', inner()),
    ];

    // Assert
    expect([events, hold.seen()]).toEqual([
      ['passed', 'passed', 'passed', 'passed'],
      { received: true, heldBack: false },
    ]);
  });

  it('holds back what goes to anything else, an element inside the approved one too', () => {
    // Arrange
    const hold = armed(known(dialog(), 'one'));

    // Act
    const events = [
      key('keydown', inner()),
      key('keypress', inner()),
      key('beforeinput', inner()),
      key('keyup', inner()),
    ];

    // Assert
    expect([events, hold.seen()]).toEqual([
      ['held', 'held', 'held', 'held'],
      { received: false, heldBack: true },
    ]);
  });

  it('drops what follows once the focus moved, and lets the key come up where its press passed', () => {
    // Arrange
    const hold = armed(known(inner(), 'one'));

    // Act
    const events = [key('keydown', inner()), key('beforeinput', dialog()), key('keyup', dialog())];

    // Assert
    expect([events, hold.seen()]).toEqual([
      ['passed', 'held', 'passed'],
      { received: true, heldBack: true },
    ]);
  });

  it('counts the text going into the approved editor as received', () => {
    // Arrange
    const hold = armed(known(inner(), 'one'));

    // Act
    const event = key('beforeinput', inner());

    // Assert
    expect([event, hold.seen()]).toEqual(['passed', { received: true, heldBack: false }]);
  });

  it('holds back text that arrives with no beforeinput, as in a frame that regained the focus', () => {
    // Arrange
    const hold = armed(known(inner(), 'one'));

    // Act
    const event = key('textInput', dialog());

    // Assert
    expect([event, hold.seen()]).toEqual(['held', { received: false, heldBack: true }]);
  });

  it('counts text that arrives with no beforeinput in the approved editor as received', () => {
    // Arrange
    const hold = armed(known(inner(), 'one'));

    // Act
    const event = key('textInput', inner());

    // Assert
    expect([event, hold.seen()]).toEqual(['passed', { received: true, heldBack: false }]);
  });

  it('says once that text was received, though the browser tells of it twice', () => {
    // Arrange
    armed(known(inner(), 'one'));

    // Act
    const events = [key('beforeinput', inner()), key('textInput', inner())];

    // Assert
    expect([events, said.map((text) => JSON.parse(text).kind)]).toEqual([
      ['passed', 'passed'],
      ['got'],
    ]);
  });

  it('takes an approved page for its body alone, and only in the top frame', () => {
    // Arrange
    const hold = armed({ page: true });
    const top = [key('keydown', inner()), key('keydown', document.body)];

    // Act
    run(hold.frames.other);
    const other = key('keydown', document.body);

    // Assert
    expect([top, other]).toEqual([['held', 'passed'], 'held']);
  });

  it('lets an approved frame’s own frames have the key, and no other frame', () => {
    // Arrange
    const hold = armed({ frame: 'the frame' });

    // Act
    const top = key('keydown', inner());
    run(hold.frames.within!.script);
    const inside = key('keydown', inner());
    run(hold.frames.other);
    const outside = key('keydown', inner());

    // Assert
    expect([top, inside, outside]).toEqual(['held', 'passed', 'held']);
  });

  it('knows the approved frame’s element by the name its read gave it', () => {
    // Arrange
    const { within } = guard.hold({ frame: 'one' }).scripts();
    known(dialog(), 'one');
    const owns = new Function(`return ${within!.owner}`)() as () => boolean;

    // Act
    const answers = [owns.call(dialog()), owns.call(inner())];

    // Assert
    expect(answers).toEqual([true, false]);
  });

  it('holds nothing of an event no person or browser made, one after its time, or once released', () => {
    // Arrange
    const hold = armed(known(inner(), 'one'));

    // Act
    const untrusted = key('keydown', dialog(), { trusted: false });
    const late = key('keydown', dialog(), { at: performance.now() + HOLD_MS + 1 });
    run(guard.hold({ page: true }).scripts().release);
    const stillHeld = key('keydown', dialog());
    run(hold.frames.release);
    const released = key('keydown', dialog());

    // Assert
    expect([untrusted, late, stillHeld, released]).toEqual(['passed', 'passed', 'held', 'passed']);
  });

  it('lasts while most of its time is left', () => {
    // Arrange
    const hold = guard.hold({ page: true });
    hold.scripts();

    // Act
    const early = hold.lasting();
    vi.advanceTimersByTime(HOLD_MS / 2);

    // Assert
    expect([early, hold.lasting()]).toEqual([true, false]);
  });

  it('holds nothing in a document made after its time', () => {
    // Arrange
    const scripts = guard.hold({ page: true }).scripts();
    vi.advanceTimersByTime(HOLD_MS + 1);

    // Act
    run(scripts.other);

    // Assert
    expect(key('keydown', inner())).toBe('passed');
  });

  it('listens again when a document is replaced, as one that reopens itself is', async () => {
    // Arrange
    run(guard.atStart);
    listeners.clear();

    // Act
    const comment = document.appendChild(document.createComment('new'));
    await Promise.resolve();
    comment.remove();

    // Assert
    expect([...listeners.keys()]).toEqual([
      'keydown',
      'keypress',
      'beforeinput',
      'textInput',
      'keyup',
    ]);
  });

  it('listens again when the document that replaced the world’s first one reopens itself', async () => {
    // Arrange: a frame’s world can be older than its document.
    run(guard.atStart);
    const later = document.implementation.createHTMLDocument();
    vi.spyOn(globalThis, 'document', 'get').mockReturnValue(later);
    run(guard.atStart);
    listeners.clear();

    // Act
    later.appendChild(later.createComment('new'));
    await Promise.resolve();

    // Assert
    expect([...listeners.keys()]).toEqual([
      'keydown',
      'keypress',
      'beforeinput',
      'textInput',
      'keyup',
    ]);
  });

  it('keeps one set of listeners in a world, and reads only what its own hold said', () => {
    // Arrange
    armed(known(inner(), 'one'));
    const first = listeners.get('keydown');
    const hold = armed({ identity: 'one' });

    // Act
    for (const text of ['not json', 'null', '{"hold":"other","kind":"got"}']) hold.heard(text);

    // Assert
    expect([listeners.get('keydown') === first, added, hold.seen()]).toEqual([
      true,
      10,
      { received: false, heldBack: false },
    ]);
  });

  it('says nothing where the office cannot be told, and holds all the same', () => {
    // Arrange
    run(guard.hold({ page: true }).scripts().other);

    // Act
    const event = key('keydown', inner());

    // Assert
    expect([event, said]).toEqual(['held', []]);
  });

  it('keeps its own world where an element of the page goes by the same name', () => {
    // Arrange: a window answers an element by its id, from its prototype and not as a property of its own.
    const prototype: object = Object.getPrototypeOf(globalThis);
    Object.defineProperty(prototype, 'cuboKeys', { value: inner(), configurable: true });

    // Act
    armed({ page: true });
    const event = key('keydown', inner());
    Reflect.deleteProperty(prototype, 'cuboKeys');

    // Assert
    expect(event).toBe('held');
  });

  it('holds text handled after the keys’ time, until released', () => {
    // Arrange
    const hold = armed(known(inner(), 'one'));
    const late = { at: performance.now() + HOLD_MS * 100 };

    // Act
    const held = [key('beforeinput', dialog(), late), key('textInput', dialog(), late)];
    run(hold.frames.release);
    const released = [key('beforeinput', dialog(), late), key('textInput', dialog(), late)];

    // Assert
    expect([held, released]).toEqual([
      ['held', 'held'],
      ['passed', 'passed'],
    ]);
  });

  it('gives up on text once its steps have run, however long each was late', () => {
    // Arrange
    armed(known(inner(), 'one'));
    const step = HOLD_MS / HOLD_STEPS;

    // Act: the clock jumps, as under a page that was busy, and runs one step.
    vi.setSystemTime(Date.now() + HOLD_MS * 2);
    vi.advanceTimersByTime(step * (HOLD_STEPS - 1));
    const before = key('beforeinput', dialog());
    vi.advanceTimersByTime(step);

    // Assert
    expect([before, key('beforeinput', dialog())]).toEqual(['held', 'passed']);
  });

  it('counts the steps of the hold there is, not of one before it', () => {
    // Arrange
    armed(known(inner(), 'one'));
    vi.advanceTimersByTime(HOLD_MS / 2);
    armed({ identity: 'one' });

    // Act
    vi.advanceTimersByTime(HOLD_MS / 2);

    // Assert
    expect(key('beforeinput', dialog())).toBe('held');
  });
});
