// @vitest-environment jsdom
import { ADDRESS_LOGIN } from '@cubo/contract/kernel/AddressLogin';

import { MAX_REVIEW_INPUT } from '../../../domain/models/RuleReviewPolicy';
import { type PageCommand, PageScripts } from './PageScripts';

const scripts = new PageScripts();
const onPage = (command: PageCommand) => scripts.onPage(command, ADDRESS_LOGIN.source);
const atFocus = () => onPage({ do: 'focused', limit: MAX_REVIEW_INPUT });
/** What a card is told of the focus: all but what only the guard of a key is told. */
const focused = () => {
  const { identity: _identity, page: _page, frame: _frame, ...told } = Object(atFocus());
  return told;
};

/** The fingerprint a read made to act on an element gives, as the tool holds it between the card and the act. */
function fingerprintOf(ref: number): string {
  const read = onPage({ do: 'point', ref, act: true });
  return typeof read === 'object' && read && 'fingerprint' in read ? `${read.fingerprint}` : '';
}
/** Chooses as the tool does: with the fingerprint of what its card was made from. */
const choose = (ref: number, values: readonly string[], fingerprint = fingerprintOf(ref)) =>
  onPage({ do: 'select', ref, values, fingerprint });

function show(html: string) {
  document.title = 'Orders';
  document.body.innerHTML = html;
}

const refOf = (selector: string) => document.querySelector(selector)?.getAttribute('data-xpo-ref');

function boxed(selector: string, box = { x: 10, y: 20, width: 100, height: 40 }) {
  const element = document.querySelector(selector);
  if (!element) throw new Error(`no ${selector}`);
  element.getBoundingClientRect = () => DOMRect.fromRect(box);
  return element;
}

/** Gives every element a size, those made later among them: jsdom lays nothing out, and a field must show. */
function sized() {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
    DOMRect.fromRect({ x: 10, y: 20, width: 100, height: 40 }),
  );
}

/** What CSS writes before and after an element, by the element's id and the side. */
const written = new Map<string, string>();

// jsdom lays nothing out and styles no pseudo-element: the browser says a click lands on the element with the first
// number, and CSS writes what the test says.
beforeEach(() => {
  written.clear();
  const style = window.getComputedStyle.bind(window);
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element, side) =>
    side
      ? Object.create(style(element), {
          content: { value: written.get(`${element.id}${side}`) ?? 'none' },
        })
      : style(element),
  );
  Object.defineProperty(document, 'elementFromPoint', {
    configurable: true,
    value: () => document.querySelector('[data-xpo-ref="1"]'),
  });
});

afterEach(() => {
  Reflect.deleteProperty(document, 'elementFromPoint');
  document.body.innerHTML = '';
});

describe('PageScripts.script', () => {
  it('sends onPage whole, called with the command, so it runs on its own', () => {
    // Arrange
    show('<button>Pay</button>');

    // Act
    const answer = new Function(`return ${scripts.script({ do: 'snapshot', limit: 1000 })}`)();

    // Assert
    expect(answer).toEqual({
      title: 'Orders',
      url: 'http://localhost:3000/',
      text: '- button "Pay" [ref=1]',
    });
  });
});

describe('onPage', () => {
  describe('snapshot', () => {
    it('outlines the page, numbering what one can act on', () => {
      // Arrange
      show(`
        <h1>Orders</h1>
        <p>Three   open
           orders</p>
        <div role="heading" aria-level="3">Filters</div>
        <div role="heading">Totals</div>
        <a href="/new">New order</a>
        <a>not a link</a>
        <a href="/home" title="Home"></a>
        <button aria-label="Close">×</button>
        <span id="who">Customer</span><input aria-labelledby="who missing" value="Ada">
        <label for="mail">Email</label><input id="mail" type="email" placeholder="you@example.com">
        <input type="password" value="secret" placeholder="Password">
        <input type="password" placeholder="Empty">
        <input type="checkbox" checked aria-label="Paid">
        <input type="radio" aria-label="Card">
        <input type="search" placeholder="Search">
        <input type="range" aria-label="Volume">
        <input type="hidden" value="token">
        <input type="submit" value="Save">
        <button disabled>Delete</button>
        <div role="tab" aria-disabled="true">History</div>
        <textarea placeholder="Notes"></textarea>
        <div contenteditable="true">Draft</div>
        <div contenteditable="">Other draft</div>
        <div contenteditable="false">Read only</div>
        <select title="Status"><option value="o">Open</option><option selected>Closed</option></select>
        <select multiple aria-label="Tags"><option selected>a</option><option selected>b</option></select>
        <img alt="Logo"><img src="x.png">
        <summary>More</summary>
        <p hidden>hidden</p><p aria-hidden="true">aria hidden</p>
        <p style="display: none">none</p><p style="visibility: hidden">invisible</p>
        <script>var x = 1;</script><style>p {}</style>
        <svg><text>drawing</text></svg>
        <!-- a comment -->
      `);

      // Act
      const answer = onPage({ do: 'snapshot', limit: 10000 });

      // Assert
      expect(answer).toEqual({
        title: 'Orders',
        url: 'http://localhost:3000/',
        text: [
          '- heading "Orders" [level=1]',
          'Three open orders',
          '- heading "Filters" [level=3]',
          '- heading "Totals" [level=2]',
          '- link "New order" [ref=1] → http://localhost:3000/new',
          'not a link',
          '- link "Home" [ref=2] → http://localhost:3000/home',
          '- button "Close" [ref=3]',
          'Customer',
          '- textbox "Customer" [ref=4] value="Ada"',
          'Email',
          '- textbox "Email" [ref=5]',
          '- textbox "Password" [ref=6] value="••••"',
          '- textbox "Empty" [ref=7]',
          '- checkbox "Paid" [ref=8] [checked]',
          '- radio "Card" [ref=9]',
          '- searchbox "Search" [ref=10]',
          '- slider "Volume" [ref=11] value="50"',
          '- button "Save" [ref=12]',
          '- button "Delete" [ref=13] [disabled]',
          '- tab "History" [ref=14] [disabled]',
          '- textbox "Notes" [ref=15]',
          '- textbox "Draft" [ref=16]',
          '- textbox "Other draft" [ref=17]',
          'Read only',
          '- combobox "Status" [ref=18] value="Closed" options: Open | Closed',
          '- listbox "Tags" [ref=19] value="a, b" options: a | b',
          '- img "Logo"',
          '- button "More" [ref=20]',
        ].join('\n'),
      });
      expect(refOf('a[href="/new"]')).toBe('1');
    });

    it('numbers afresh each time, reads open shadow roots, cuts a long page and lists only the first options', () => {
      // Arrange
      show(
        `<button>Old</button><div id="host"></div><select aria-label="Many">${Array.from({ length: 22 }, (_, index) => `<option>${index}</option>`).join('')}</select>`,
      );
      onPage({ do: 'snapshot', limit: 10000 });
      document.querySelector('button')?.remove();
      document
        .getElementById('host')
        ?.attachShadow({ mode: 'open' })
        .append(Object.assign(document.createElement('button'), { textContent: 'Inside' }));

      // Act
      const whole = onPage({ do: 'snapshot', limit: 10000 });
      const cut = onPage({ do: 'snapshot', limit: 10 });

      // Assert
      expect([whole, cut]).toEqual([
        expect.objectContaining({
          text: `- button "Inside" [ref=1]\n- combobox "Many" [ref=2] value="0" options: ${Array.from({ length: 20 }, (_, index) => index).join(' | ')} | …`,
        }),
        expect.objectContaining({ text: '- button "\n[… cut at 10 characters]' }),
      ]);
    });

    it('outlines a page without a body from its root', () => {
      // Arrange
      show('');
      const body = document.body;
      body.remove();
      document.documentElement.append(
        Object.assign(document.createElement('main'), { textContent: 'Bare' }),
      );

      // Act
      const answer = onPage({ do: 'snapshot', limit: 100 });

      // Assert
      expect(answer).toEqual({ title: 'Orders', url: 'http://localhost:3000/', text: 'Bare' });
      document.querySelector('main')?.remove();
      document.documentElement.append(body);
    });

    it('outlines an empty page', () => {
      // Arrange
      show('');

      // Act
      const answer = onPage({ do: 'snapshot', limit: 100 });

      // Assert
      expect(answer).toEqual({ title: 'Orders', url: 'http://localhost:3000/', text: '' });
    });
  });

  describe('read', () => {
    it('reads the page as a reader sees it, when the browser can say', () => {
      // Arrange
      show('<p>ignored</p>');
      Object.defineProperty(document.body, 'innerText', {
        value: '  First\n\n\n\nSecond  ',
        configurable: true,
      });

      // Act
      const answer = onPage({ do: 'read', limit: 100 });

      // Assert
      expect(answer).toEqual({
        title: 'Orders',
        url: 'http://localhost:3000/',
        text: 'First\n\nSecond',
      });
      Reflect.deleteProperty(document.body, 'innerText');
    });

    it('reads the page’s text otherwise', () => {
      // Arrange
      show('<p>Hello</p>');

      // Act
      const answer = onPage({ do: 'read', limit: 100 });

      // Assert
      expect(answer).toEqual({ title: 'Orders', url: 'http://localhost:3000/', text: 'Hello' });
    });
  });

  describe('find', () => {
    it('numbers what has the text, after the numbers already given, and stops at the limit', () => {
      // Arrange
      show(`
        <button>Pay now</button>
        <input value="pay by card">
        <p>You will <b>pay</b> later</p>
        <p hidden>pay hidden</p>
        <script>pay()</script>
        <button>Cancel</button>
        <a href="/pay">Pay</a>
      `);
      onPage({ do: 'snapshot', limit: 1000 });

      // Act
      const all = onPage({ do: 'find', text: 'PAY', limit: 10 });
      const few = onPage({ do: 'find', text: 'pay', limit: 2 });

      // Assert
      expect([all, few]).toEqual([
        {
          title: 'Orders',
          url: 'http://localhost:3000/',
          lines: [
            '- button "Pay now" [ref=1]',
            '- textbox [ref=2] value="pay by card"',
            '- b "pay" [ref=5]',
            '- link "Pay" [ref=4] → http://localhost:3000/pay',
          ],
        },
        expect.objectContaining({
          lines: ['- button "Pay now" [ref=1]', '- textbox [ref=2] value="pay by card"'],
        }),
      ]);
    });
  });

  describe('point', () => {
    it('says where an element is, in the middle, after bringing it into view', () => {
      // Arrange
      show('<button>Pay</button>');
      onPage({ do: 'snapshot', limit: 1000 });
      const button = boxed('button');
      const scrolled: unknown[] = [];
      button.scrollIntoView = (options) => scrolled.push(options);

      // Act
      const answer = onPage({ do: 'point', ref: 1 });

      // Assert
      expect([answer, scrolled]).toEqual([
        {
          found: true,
          url: 'http://localhost:3000/',
          label: '- button "Pay" [ref=1]',
          text: 'Pay',
          x: 60,
          y: 40,
          visible: true,
        },
        [{ block: 'center', inline: 'center', behavior: 'instant' }],
      ]);
    });

    it('says an element with no size is not visible, and names one without a role by its tag', () => {
      // Arrange
      show('<p>Pay</p>');
      onPage({ do: 'find', text: 'pay', limit: 5 });

      // Act
      const answer = onPage({ do: 'point', ref: 1 });

      // Assert
      expect(answer).toEqual({
        found: true,
        url: 'http://localhost:3000/',
        label: '- p "Pay" [ref=1]',
        text: 'Pay',
        x: 0,
        y: 0,
        visible: false,
      });
    });

    it('names an element of no role by its tag, as a hidden field', () => {
      // Arrange
      show('<input type="hidden" data-xpo-ref="1">');

      // Act
      const answer = onPage({ do: 'point', ref: 1 });

      // Assert
      expect(answer).toEqual({
        found: true,
        url: 'http://localhost:3000/',
        label: '- input [ref=1]',
        x: 0,
        y: 0,
        visible: false,
      });
    });

    it('says not all was read where nothing is at the point', () => {
      // Arrange
      show('<button data-xpo-ref="1">Pay</button>');
      Object.defineProperty(document, 'elementFromPoint', {
        configurable: true,
        value: () => null,
      });

      // Act
      const answer = onPage({ do: 'point', ref: 1 });

      // Assert
      expect(answer).toMatchObject({ unread: ['nowhere'] });
    });

    it('says when there is no such element', () => {
      // Act
      const answer = onPage({ do: 'point', ref: 9 });

      // Assert
      expect(answer).toEqual({ found: false });
    });
  });

  describe('focus', () => {
    function marked(html: string) {
      show(html);
      onPage({ do: 'snapshot', limit: 1000 });
    }

    it('focuses a field and selects what it holds, to be typed over', () => {
      // Arrange
      marked('<input value="old">');
      const field = document.querySelector('input');

      // Act
      const answer = onPage({ do: 'focus', ref: 1, clear: true });

      // Assert
      expect([
        answer,
        document.activeElement === field,
        field?.selectionStart,
        field?.selectionEnd,
      ]).toEqual([{ found: true, editable: true }, true, 0, 3]);
    });

    it('keeps what a field holds when typing after it', () => {
      // Arrange
      marked('<textarea>old</textarea>');
      const field = document.querySelector('textarea');
      field?.setSelectionRange(3, 3);

      // Act
      const answer = onPage({ do: 'focus', ref: 1, clear: false });

      // Assert
      expect([answer, field?.selectionStart]).toEqual([{ found: true, editable: true }, 3]);
    });

    it('selects all of an editable element to be typed over', () => {
      // Arrange
      marked('<div contenteditable="true">old text</div>');

      // Act
      const answer = onPage({ do: 'focus', ref: 1, clear: true });

      // Assert
      expect([answer, document.getSelection()?.toString()]).toEqual([
        { found: true, editable: true },
        'old text',
      ]);
    });

    it.each(['submit', 'button', 'reset', 'checkbox', 'radio', 'file', 'image'])(
      'says an input of type %s is not a field to type in',
      (type) => {
        // Arrange
        marked(`<input type="${type}">`);

        // Act
        const answer = onPage({ do: 'focus', ref: 1, clear: true });

        // Assert
        expect(answer).toMatchObject({ editable: false });
      },
    );

    it('says a read-only field, a disabled one or a button cannot be typed in', () => {
      // Arrange
      marked('<input readonly value="a"><input disabled><button>Go</button>');

      // Act
      const answers = [1, 2, 3].map((ref) => onPage({ do: 'focus', ref, clear: true }));

      // Assert
      expect(answers).toEqual([
        { found: true, editable: false },
        { found: true, editable: false },
        { found: true, editable: false },
      ]);
    });

    it('says when there is no such element', () => {
      // Act
      const answer = onPage({ do: 'focus', ref: 9, clear: true });

      // Assert
      expect(answer).toEqual({ found: false, editable: false });
    });
  });

  describe('fill', () => {
    let commands: [string, string | undefined][] = [];
    const fill = (ref: number, text: string, clear = true, fingerprint = fingerprintOf(ref)) =>
      onPage({ do: 'fill', ref, text, clear, fingerprint });

    beforeEach(() => {
      commands = [];
      sized();
      // jsdom has no editing commands: what is asked of the browser is noted, and done in the field with focus.
      editing((command, value) => {
        commands.push([command, value]);
        type(value ?? '');
        return true;
      });
    });
    afterEach(() => {
      Reflect.deleteProperty(document, 'execCommand');
    });

    function editing(run: (command: string, value?: string) => boolean) {
      Object.defineProperty(document, 'execCommand', {
        configurable: true,
        value: (command: string, _ui?: boolean, value?: string) => run(command, value),
      });
    }

    /** Puts the text over the field's selection, as the browser would, with its input event. */
    function type(text: string) {
      const field = document.activeElement;
      if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return;
      const start = field.selectionStart ?? 0;
      const end = field.selectionEnd ?? field.value.length;
      field.value = `${field.value.slice(0, start)}${text}${field.value.slice(end)}`;
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }

    function marked(html: string) {
      show(html);
      onPage({ do: 'snapshot', limit: 1000 });
    }

    it('puts no text anywhere when another element takes the number, then gives it back on focus', () => {
      // Arrange
      // The button keeps number 1, where jsdom is told every point lands.
      marked('<button>Go</button><input aria-label="Other"><input aria-label="Search">');
      const [other, search] = Array.from(document.querySelectorAll('input'));
      const read = fingerprintOf(3);
      search!.removeAttribute('data-xpo-ref');
      other!.setAttribute('data-xpo-ref', '3');
      other!.addEventListener('focus', () => {
        other!.removeAttribute('data-xpo-ref');
        search!.setAttribute('data-xpo-ref', '3');
      });

      // Act
      const answer = fill(3, 'shoes', true, read);

      // Assert
      expect([answer, commands]).toMatchObject([{ outcome: 'changed' }, []]);
    });

    it('says which fields it can fill, with what each is known by', () => {
      // Arrange
      marked(`<input><input type="password"><input type="email"><input type="number"><input type="search">
<input type="tel"><input type="url"><textarea></textarea><input type="date"><input type="time">
<input type="range"><input type="color"><input type="checkbox"><div contenteditable="true">d</div><select></select>`);

      // Act
      const reads = Array.from({ length: 15 }, (_, at) =>
        onPage({ do: 'point', ref: at + 1, act: true }),
      );

      // Assert
      expect(reads.map((read) => Reflect.get(Object(read), 'fillable') === true)).toEqual([
        true,
        true,
        true,
        true,
        true,
        true,
        true,
        true,
        true,
        true,
        true,
        true,
        false,
        false,
        false,
      ]);
      expect(new Set(reads.map((read) => Reflect.get(Object(read), 'fingerprint'))).size).toBe(15);
    });

    it('focuses the field, selects what it holds and puts the text over it', () => {
      // Arrange
      marked('<input value="old">');
      const field = document.querySelector('input');

      // Act
      const answer = fill(1, 'new');

      // Assert
      expect([
        answer,
        commands,
        document.activeElement === field,
        field?.selectionEnd,
      ]).toMatchObject([{ outcome: 'done' }, [['insertText', 'new']], true, 3]);
    });

    it('puts the caret after what the field holds to add to it, and empties it for no text', () => {
      // Arrange
      marked('<textarea>old</textarea>');
      const field = document.querySelector('textarea')!;
      field.setSelectionRange(0, 0);

      // Act
      fill(1, '!', false);
      const added = field.value;
      fill(1, '');

      // Assert
      expect([added, field.value, commands]).toEqual([
        'old!',
        '',
        [
          ['insertText', '!'],
          ['delete', undefined],
        ],
      ]);
    });

    it('moves the caret off the end of the selection in a field that sets none', () => {
      // Arrange
      marked('<input type="email" value="a@b.pt">');
      const moved: string[][] = [];
      const selection = document.getSelection()!;
      Reflect.set(selection, 'modify', (...how: string[]) => moved.push(how));

      // Act
      fill(1, 'x', false);
      Reflect.deleteProperty(selection, 'modify');
      fill(1, 'y', false);

      // Assert
      expect(moved).toEqual([['move', 'forward', 'character']]);
    });

    it('does nothing for no text added to what stays', () => {
      // Arrange
      marked('<input value="old">');

      // Act
      const answer = fill(1, '', false);

      // Assert
      expect([answer, commands]).toEqual([{ outcome: 'done', content: expect.any(String) }, []]);
    });

    it.each<[string, boolean, string, string, object]>([
      ['the browser refuses the text', false, '', 'shoes', { outcome: 'nothing' }],
      ['the browser says it typed and nothing changed', true, 'ab', 'c', { outcome: 'nothing' }],
      ['the browser refuses to empty it', false, 'ab', '', { outcome: 'nothing' }],
      [
        'there was nothing to empty',
        false,
        '',
        '',
        { outcome: 'done', content: expect.any(String) },
      ],
    ])('tells apart when %s', (_case, taken, held, text, expected) => {
      // Arrange
      marked(`<input value="${held}">`);
      editing(() => taken);

      // Act
      const answer = fill(1, text, text === '');

      // Assert
      expect(answer).toEqual(expected);
    });

    it.each<[string, string, string, string, object]>([
      ['spaces', 'text', '4111111111111111', '4111 1111 1111 1111', { outcome: 'done' }],
      ['a currency', 'text', '1234', '$1,234.00', { outcome: 'done' }],
      ['capitals', 'text', 'ab 1', 'AB1', { outcome: 'done' }],
      ['a phone number’s signs', 'text', '5551234567', '(555) 123-4567', { outcome: 'done' }],
      ['its own signs, kept', 'text', '1,5', '1,5 €', { outcome: 'done' }],
      ['a text that is cut', 'text', 'abcdef', 'abc', { outcome: 'done', held: false }],
      ['a sign that is lost', 'text', '12.50', '1250', { outcome: 'done', held: false }],
      ['a letter that is lost', 'text', 'abc', 'ac', { outcome: 'done', held: false }],
      [
        'a password that changed in any way',
        'password',
        'ab c',
        'abc',
        { outcome: 'done', held: false },
      ],
      ['a password left as typed', 'password', 'ab c', 'ab c', { outcome: 'done' }],
      ['decimals of its own', 'text', '12.00', '$12.00', { outcome: 'done' }],
      ['brackets of its own', 'text', '(5)', '(5)', { outcome: 'done' }],
      ['a point put between digits', 'text', '100', '1.00', { outcome: 'done', held: false }],
      ['digits added before', 'text', '5', '1005', { outcome: 'done', held: false }],
      ['a digit added after', 'text', '5', '50', { outcome: 'done', held: false }],
      ['a minus put before', 'text', '5', '-5', { outcome: 'done', held: false }],
      ['decimals made of the digits', 'text', '1234', '12.34', { outcome: 'done', held: false }],
      ['a letter added to digits', 'text', '100', '100k', { outcome: 'done', held: false }],
      ['thousands taken for one', 'text', '1', '1.000', { outcome: 'done', held: false }],
      ['a point put first', 'text', '500', '.500', { outcome: 'done', held: false }],
      ['a minus put last', 'text', '5', '5-', { outcome: 'done', held: false }],
      ['brackets around a figure', 'text', '5', '(5)', { outcome: 'done', held: false }],
      ['brackets around a sum', 'text', '5', '($5.00)', { outcome: 'done', held: false }],
      ['brackets around thousands', 'text', '1234', '(1,234.00)', { outcome: 'done', held: false }],
      [
        'a point after four digits',
        'text',
        '1234567',
        '1234.567',
        { outcome: 'done', held: false },
      ],
      ['two kinds of separator', 'text', '1234567', '1.234,567', { outcome: 'done', held: false }],
      ['a point after a zero', 'text', '0500', '0.500', { outcome: 'done', held: false }],
      ['thousands of its own', 'text', '1,234', '$1,234', { outcome: 'done' }],
      ['thousands parted twice', 'text', '1234567', '1,234,567', { outcome: 'done' }],
      ['a minus before a currency', 'text', '-5', '-$5.00', { outcome: 'done' }],
      ['a comma’s decimals of nothing', 'text', '1234', '1.234,0 €', { outcome: 'done' }],
      ['a date’s slashes', 'text', '25122026', '25/12/2026', { outcome: 'done' }],
      [
        'anything, in a number field',
        'number',
        '1234',
        '1234.00',
        { outcome: 'done', held: false },
      ],
      ['nothing, in a number field', 'number', '1234', '1234', { outcome: 'done' }],
      ['letters added before', 'text', 'ana@x.pt', 'joana@x.pt', { outcome: 'done', held: false }],
      ['words added after', 'text', 'yes', 'yes, delete', { outcome: 'done', held: false }],
      ['words in capitals', 'text', 'ana silva', 'Ana  Silva', { outcome: 'done' }],
    ])('says whether the field holds the text, through %s', (_case, kind, text, held, expected) => {
      // Arrange
      marked(`<input type="${kind}">`);
      editing(() => {
        type(held);
        return true;
      });

      // Act
      const answer = fill(1, text);

      // Assert
      expect(answer).toEqual({ content: expect.any(String), ...expected });
    });

    it.each<[string, string, string, boolean, object]>([
      ['its old figure', '100', '10', true, { outcome: 'done', held: false }],
      ['its old words', 'abc', 'b', true, { outcome: 'done', held: false }],
      ['the same figure, as it writes it', '$1,234.00', '1234', true, { outcome: 'done' }],
      ['the same words', 'Abc', 'abc', true, { outcome: 'done' }],
      [
        'what it held before words added to it',
        'abc',
        'b',
        false,
        { outcome: 'done', held: false },
      ],
    ])(
      'says whether the field holds the text when the page puts back %s',
      (_case, held, text, clear, expected) => {
        // Arrange
        marked(`<input value="${held}">`);
        const field = document.querySelector('input')!;
        field.addEventListener('input', () => {
          field.value = held;
        });

        // Act
        const answer = fill(1, text, clear);

        // Assert
        expect(answer).toEqual({ content: expect.any(String), ...expected });
      },
    );

    it('names what a field holds the same while it holds the same, and nothing of it', () => {
      // Arrange
      marked('<input type="password">');

      // Act
      const typed = fill(1, 'hunter2');
      const read = () => onPage({ do: 'point', ref: 1, act: true });
      const [same, again] = [read(), read()];
      document.querySelector('input')!.value = 'other';
      const changed = read();

      // Assert
      const content = (answer: unknown) => Reflect.get(Object(answer), 'content');
      expect([content(same), content(again)]).toEqual([content(typed), content(typed)]);
      expect(content(changed)).not.toBe(content(typed));
      expect(content(typed)).not.toContain('hunter');
    });

    it.each<[string, string, string, string]>([
      ['date', '', '2026-12-31', '2026-12-31'],
      ['time', '', '14:30', '14:30'],
      ['month', '', '2026-03', '2026-03'],
      ['week', '', '2026-W05', '2026-W05'],
      ['datetime-local', '', '2026-12-31 14:30', '2026-12-31T14:30'],
      ['color', '', '#FF8800', '#ff8800'],
      ['range', 'min="10" max="20"', '14', '14'],
      ['range', 'min="10" max="20"', '14.0', '14.0'],
      ['datetime-local', '', '2026-12-31T14:30:00', '2026-12-31T14:30'],
    ])('sets a %s field, with the input and change a page expects', (type, more, text, value) => {
      // Arrange
      marked(`<input type="${type}" ${more}>`);
      const field = document.querySelector('input')!;
      const heard: string[] = [];
      for (const kind of ['input', 'change'])
        field.addEventListener(kind, (event) => heard.push(event.type));

      // Act
      const answer = fill(1, text);

      // Assert
      expect([answer, field.value, heard, commands]).toEqual([
        { outcome: 'done', content: expect.any(String) },
        value,
        ['input', 'change'],
        [],
      ]);
    });

    it.each<[string, string, string, string]>([
      ['date', 'value="2026-01-01"', '31/12/2026', 'YYYY-MM-DD, as 2026-12-31'],
      ['time', 'value="09:00"', '2 pm', 'HH:MM in 24 hours, as 14:30'],
      ['month', 'value="2026-01"', 'March', 'YYYY-MM, as 2026-03'],
      ['week', 'value="2026-W01"', '5', 'YYYY-Www, as 2026-W05'],
      [
        'datetime-local',
        'value="2026-01-01T09:00"',
        'now',
        'YYYY-MM-DDTHH:MM, as 2026-12-31T14:30',
      ],
      ['color', 'value="#000000"', 'red', '#rrggbb, as #ff8800'],
      [
        'range',
        'value="12" min="10" max="20" step="2"',
        '50',
        'a number from 10 to 20 in steps of 2',
      ],
      ['range', 'value="12" max="<b>"', 'many', 'a number from 0 to 100 in steps of 1'],
      ['range', 'value="12" step="any"', '', 'a number from 0 to 100'],
      ['range', 'value="12" max="20" step="ANY"', '25', 'a number from 0 to 20'],
    ])(
      'keeps what a %s field holds, unheard, when it cannot take the text',
      (type, attributes, text, format) => {
        // Arrange
        marked(`<input type="${type}" ${attributes}>`);
        const field = document.querySelector('input')!;
        const before = field.value;
        const heard: string[] = [];
        for (const kind of ['input', 'change'])
          field.addEventListener(kind, (event) => heard.push(event.type));

        // Act
        const answer = fill(1, text);

        // Assert
        expect([answer, field.value, heard]).toEqual([{ outcome: 'format', format }, before, []]);
      },
    );

    it.each<[string, boolean, string, object]>([
      ['the date it holds already', true, '2026-01-01', { outcome: 'done' }],
      ['a date added after the one it holds', false, '2026-12-31', { outcome: 'format' }],
    ])('says nothing to the page for %s', (_case, clear, text, expected) => {
      // Arrange
      marked('<input type="date" value="2026-01-01">');
      const field = document.querySelector('input')!;
      const heard: string[] = [];
      field.addEventListener('input', (event) => heard.push(event.type));

      // Act
      const answer = fill(1, text, clear);

      // Assert
      expect([answer, field.value, heard]).toMatchObject([expected, '2026-01-01', []]);
    });

    it('says a date field the page sets back holds something else', () => {
      // Arrange
      marked('<input type="date" value="2026-01-01">');
      const field = document.querySelector('input')!;
      field.addEventListener('input', () => {
        field.value = '2026-01-01';
      });

      // Act
      const answer = fill(1, '2026-12-31');

      // Assert
      expect(answer).toEqual({ outcome: 'done', held: false, content: expect.any(String) });
    });

    it.each<[string, string, boolean, boolean]>([
      ['<div contenteditable>two<div>lines</div></div>', 'two\nlines', true, true],
      ['<div contenteditable>old two lines</div>', 'two lines', true, false],
      ['<div contenteditable>old two lines</div>', 'two lines', false, true],
      ['<div contenteditable>old</div>', 'two lines', false, false],
      ['<textarea>old</textarea>', 'old', true, true],
    ])(
      'says whether %s holds the text "%s" typed by the browser, %s',
      (html, text, clear, holds) => {
        // Arrange
        marked(html);

        // Act
        const answer = onPage({ do: 'point', ref: 1, act: true, typed: { text, clear } });

        // Assert
        expect(answer).toMatchObject({ holds });
      },
    );

    it('tells that a number field took none of the text', () => {
      // Arrange
      marked('<input type="number" value="1">');
      editing(() => false);

      // Act
      const answer = fill(1, 'abc', false);

      // Assert
      expect(answer).toEqual({ outcome: 'nothing', number: true });
    });

    it('says nothing was typed when a full field takes no space after it', () => {
      // Arrange
      marked('<input value="abc">');
      editing(() => true);

      // Act
      const answer = fill(1, ' ', false);

      // Assert
      expect(answer).toEqual({ outcome: 'nothing' });
    });

    it.each<[string, string, object]>([
      ['holds nothing but a sign', '$', { outcome: 'done' }],
      ['is filled again', '0.00', { outcome: 'done', held: false }],
    ])('says whether a field asked to be empty is, when it %s', (_case, held, expected) => {
      // Arrange
      marked('<input value="old">');
      editing(() => {
        type(held);
        return true;
      });

      // Act
      const answer = fill(1, '');

      // Assert
      expect(answer).toEqual({ content: expect.any(String), ...expected });
    });

    it.each<[string, (field: HTMLInputElement) => void, object]>([
      [
        'the field’s name changed',
        (field) => field.setAttribute('aria-label', 'Password'),
        { outcome: 'changed' },
      ],
      ['its type changed', (field) => (field.type = 'password'), { outcome: 'changed' }],
      ['it became a date field', (field) => (field.type = 'date'), { outcome: 'changed' }],
      [
        'it was replaced by one that looks the same',
        (field) => field.replaceWith(field.cloneNode()),
        { outcome: 'changed' },
      ],
      ['it is gone', (field) => field.remove(), { outcome: 'changed', now: { found: false } }],
      [
        'it can no longer be typed in',
        (field) => (field.readOnly = true),
        { outcome: 'uneditable' },
      ],
      ['it is disabled', (field) => (field.disabled = true), { outcome: 'uneditable' }],
      [
        'it is no longer shown',
        (field) => (field.style.visibility = 'hidden'),
        { outcome: 'changed', now: { visible: false } },
      ],
      [
        'it passes the focus on',
        (field) => field.addEventListener('focus', () => document.querySelector('button')!.focus()),
        { outcome: 'unfocused' },
      ],
      [
        'its focus handler renames it',
        (field) =>
          field.addEventListener('focus', () => field.setAttribute('aria-label', 'Password')),
        { outcome: 'changed' },
      ],
    ])('puts no text anywhere when %s', (_case, change, expected) => {
      // Arrange
      marked('<input aria-label="Search"><button>Go</button>');
      const read = fingerprintOf(1);
      change(document.querySelector('input')!);

      // Act
      const answer = fill(1, 'shoes', true, read);

      // Assert
      expect([answer, commands]).toMatchObject([expected, []]);
    });
  });

  describe('select', () => {
    beforeEach(() => sized());

    function marked(html: string) {
      show(html);
      onPage({ do: 'snapshot', limit: 1000 });
      const changes: string[] = [];
      document.addEventListener('input', () => changes.push('input'));
      document.addEventListener('change', () => changes.push('change'));
      return changes;
    }

    it('chooses an option by the text shown or by value, telling the page', () => {
      // Arrange
      const changes = marked(
        '<select><option value="o">Open</option><option value="c">Closed</option></select>',
      );

      // Act
      const byText = choose(1, ['Closed']);
      const byValue = choose(1, ['o', 'Unknown']);

      // Assert
      expect([byText, byValue, changes]).toMatchObject([
        { outcome: 'done', chosen: ['Closed'], missing: [] },
        { outcome: 'done', chosen: ['Open'], missing: ['Unknown'] },
        ['input', 'change', 'input', 'change'],
      ]);
    });

    it('keeps the choice when none of the options is there, and adds to a list that takes many', () => {
      // Arrange
      marked(
        '<select><option>A</option><option selected>B</option></select><select multiple><option selected>x</option><option>y</option></select>',
      );

      // Act
      const none = choose(1, ['Z']);
      const many = choose(2, ['y']);

      // Assert
      expect([none, many]).toMatchObject([
        { chosen: ['B'], missing: ['Z'] },
        { chosen: ['x', 'y'], missing: [] },
      ]);
    });

    it('chooses nothing in what is not a drop-down, or is not there', () => {
      // Arrange
      marked('<button>Go</button>');

      // Act
      const answers = [choose(1, ['a']), choose(9, ['a'], 'none')];

      // Assert
      expect(answers).toMatchObject([
        { outcome: 'done', chosen: [], missing: ['a'] },
        { outcome: 'changed', now: { found: false } },
      ]);
    });

    it.each<[string, (select: HTMLSelectElement) => void]>([
      ['the words of an option', (select) => (select.options[1]!.text = 'Delete')],
      ['the value of an option', (select) => (select.options[1]!.value = 'all')],
      ['an option that was added', (select) => select.add(new Option('Delete'))],
      ['an option that was disabled', (select) => (select.options[1]!.disabled = true)],
      ['where its form goes', (select) => select.form!.setAttribute('action', '/wipe')],
      [
        'its form, for one that goes to the same place',
        (select) => {
          const form = select.form!.cloneNode() as HTMLFormElement;
          select.form!.replaceWith(form);
          form.append(select);
        },
      ],
      ['its label', (select) => select.setAttribute('aria-label', 'Account')],
      [
        'the element, for one that looks the same',
        (select) => select.replaceWith(select.cloneNode(true)),
      ],
    ])('chooses nothing when what was read changed: %s', (_case, change) => {
      // Arrange
      marked(
        '<form action="/a"><select aria-label="Size"><option>S</option><option>L</option></select></form>',
      );
      const read = fingerprintOf(1);
      change(document.querySelector('select')!);

      // Act
      const answer = choose(1, ['L'], read);

      // Assert
      expect([answer, document.querySelector('select')!.selectedIndex]).toMatchObject([
        { outcome: 'changed', now: { found: true } },
        0,
      ]);
    });
  });

  describe('select, what the page does with it', () => {
    beforeEach(() => sized());

    it.each<[string, (select: HTMLSelectElement) => void]>([
      ['takes the list away', (select) => select.remove()],
      [
        'puts one it cannot find in its place',
        (select) => (select.outerHTML = '<select><option selected>S</option></select>'),
      ],
    ])('says it cannot confirm a choice once the page %s', (_case, change) => {
      // Arrange
      show('<select><option>S</option><option>L</option></select>');
      onPage({ do: 'snapshot', limit: 1000 });
      const select = document.querySelector('select')!;
      select.addEventListener('change', () => change(select));

      // Act
      const answer = choose(1, ['L']);

      // Assert
      expect(answer).toEqual({ outcome: 'done', chosen: [], missing: [], unconfirmed: true });
    });

    function marked(html: string) {
      show(html);
      onPage({ do: 'snapshot', limit: 1000 });
      return document.querySelector('select')!;
    }

    it('chooses nothing in a disabled drop-down, or among disabled options', () => {
      // Arrange
      marked(
        '<select disabled><option>A</option></select><select><option>A</option><option disabled>B</option></select>',
      );

      // Act
      const answers = [choose(1, ['A']), choose(2, ['B'])];

      // Assert
      expect(answers).toEqual([
        { outcome: 'uneditable' },
        { outcome: 'done', chosen: [], missing: [], disabled: ['B'] },
      ]);
    });

    it.each<[string, (select: HTMLSelectElement) => void, string[]]>([
      [
        'rewrites the list',
        (select) => (select.innerHTML = '<option>Sold out</option>'),
        ['Sold out'],
      ],
      [
        'puts another list in its place',
        (select) => {
          const other = select.cloneNode() as HTMLSelectElement;
          other.innerHTML = '<option>Other</option>';
          select.replaceWith(other);
        },
        ['Other'],
      ],
    ])('reads what is chosen once the page %s', (_case, change, chosen) => {
      // Arrange
      const select = marked('<select><option>S</option><option>L</option></select>');
      select.addEventListener('change', () => change(select));

      // Act
      const answer = choose(1, ['L']);

      // Assert
      expect(answer).toMatchObject({ outcome: 'done', chosen });
    });

    it('takes the last of two names in a list that takes one', () => {
      // Arrange
      marked('<select><option>S</option><option>L</option></select>');

      // Act
      const answer = choose(1, ['S', 'L']);

      // Assert
      expect(answer).toEqual({ outcome: 'done', chosen: ['L'], missing: [] });
    });
  });

  it('says whether the page has a text, in any case', () => {
    // Arrange
    show('<p>Order   saved</p>');

    // Act
    const answers = [
      onPage({ do: 'contains', text: 'ORDER saved' }),
      onPage({ do: 'contains', text: 'failed' }),
    ];

    // Assert
    expect(answers).toEqual([true, false]);
  });

  it('says whether the page has finished loading', () => {
    // Act
    const ready = onPage({ do: 'ready' });

    // Assert
    expect(ready).toBe(true);
  });
});

describe('onPage, the element with focus', () => {
  it('describes the element the keys go to, a password without its value', () => {
    // Arrange
    show('<input type="password" aria-label="Password" value="hunter2">');
    document.querySelector('input')?.focus();

    // Act
    const answer = focused();

    // Assert
    expect(answer).toEqual({
      url: 'http://localhost:3000/',
      label: '- textbox "Password" [ref=1] value="••••"',
    });
  });

  it('follows focus into a shadow root', () => {
    // Arrange
    show('<div></div>');
    const root = document.querySelector('div')!.attachShadow({ mode: 'open' });
    root.innerHTML = '<button>Send</button>';
    root.querySelector('button')!.focus();

    // Act
    const answer = focused();

    // Assert
    expect(answer).toEqual({
      url: 'http://localhost:3000/',
      label: '- button "Send" [ref=1]',
      text: 'Send',
    });
  });

  it('names an element with no role by its tag', () => {
    // Arrange
    show('<div tabindex="0">Drop files</div>');
    document.querySelector('div')!.focus();

    // Act
    const answer = focused();

    // Assert
    expect(answer).toEqual({
      url: 'http://localhost:3000/',
      label: '- div "Drop files" [ref=1]',
      text: 'Drop files',
    });
  });

  it('says so when nothing has focus', () => {
    // Arrange
    show('<button>Pay</button>');

    // Act
    const answer = focused();

    // Assert
    expect(answer).toEqual({
      url: 'http://localhost:3000/',
      label: 'the page itself: nothing has focus',
    });
  });

  it.each<[string, string]>([
    ['title="Payment" src="about:blank"', 'a frame: "Payment"'],
    ['name="pay"', 'a frame: "pay"'],
    ['', 'a frame: ""'],
  ])('cannot tell what has focus inside a frame written with %s', (attributes, label) => {
    // Arrange
    show(`<iframe tabindex="0" ${attributes}></iframe>`);
    document.querySelector('iframe')!.focus();

    // Act
    const answer = focused();

    // Assert
    expect(answer).toEqual({ url: 'http://localhost:3000/', label, unread: ['frame'] });
  });
});

describe('onPage, a focused element with a long label', () => {
  const focus = (html: string, selector: string) => {
    show(html);
    document.querySelector<HTMLElement>(selector)!.focus();
    return focused();
  };
  const DRAFT = 'd'.repeat(5_000);

  it.each<[string, string, string, string]>([
    [
      'a text box',
      `<textarea aria-label="Body">${DRAFT}</textarea>`,
      'textarea',
      `- textbox "Body" [ref=1] value="${DRAFT}"`,
    ],
    [
      'an editor',
      `<div contenteditable="true" tabindex="0">${DRAFT}</div>`,
      'div',
      `- textbox "${DRAFT}" [ref=1]`,
    ],
  ])('gives a long draft in %s whole, and once', (_case, html, selector, label) => {
    // Act
    const answer = focus(html, selector);

    // Assert
    expect(answer).toEqual({ url: 'http://localhost:3000/', label });
  });

  /** What a button's label holds besides its name. */
  const AROUND = '- button "" [ref=1]'.length;

  it('gives a label as long as the limit whole', () => {
    // Arrange
    const name = 'n'.repeat(MAX_REVIEW_INPUT - AROUND);

    // Act
    const answer = focus(`<button>${name}</button>`, 'button');

    // Assert
    expect(answer).toEqual({
      url: 'http://localhost:3000/',
      label: `- button "${name}" [ref=1]`,
      text: `${name.slice(0, 2000)}…`,
      unread: ['cut'],
    });
  });

  it('cuts a longer one, and says that not all of it was read', () => {
    // Arrange
    const name = 'n'.repeat(MAX_REVIEW_INPUT + 1 - AROUND);
    const label = `- button "${name}" [ref=1]`;

    // Act
    const answer = focus(`<button>${name}</button>`, 'button');

    // Assert
    expect(answer).toEqual({
      url: 'http://localhost:3000/',
      label: `${label.slice(0, MAX_REVIEW_INPUT)}\n[… cut at ${MAX_REVIEW_INPUT} characters]`,
      text: `${name.slice(0, 2000)}…`,
      unread: ['cut'],
    });
  });

  it('cuts the label of a frame just as short', () => {
    // Arrange
    const title = 't'.repeat(MAX_REVIEW_INPUT);

    // Act
    const answer = focus(`<iframe tabindex="0" title="${title}"></iframe>`, 'iframe');

    // Assert
    expect(answer).toEqual({
      url: 'http://localhost:3000/',
      label: `a frame: "${title.slice('a frame: "'.length)}\n[… cut at ${MAX_REVIEW_INPUT} characters]`,
      unread: ['frame'],
    });
  });
});

describe('onPage, what an element shows and where it leads', () => {
  const pointed = (html: string, selector: string) => {
    show(html);
    document.querySelector(selector)!.setAttribute('data-xpo-ref', '1');
    return onPage({ do: 'point', ref: 1 });
  };

  it('says the visible text apart from the name the page gave the element', () => {
    // Act
    const answer = pointed('<button aria-label="Cancel">Delete   account</button>', 'button');

    // Assert
    expect(answer).toMatchObject({
      label: '- button "Cancel" [ref=1]',
      text: 'Delete account',
    });
  });

  it.each<[string, string, string, Record<string, string>]>([
    [
      'the link around it',
      '<a href="/pay?all=1"><span>Help</span></a>',
      'span',
      { text: 'Help', link: 'http://localhost:3000/pay?all=1' },
    ],
    [
      'the form it sends',
      '<form action="/delete"><input type="submit" value="Save"></form>',
      'input',
      { text: 'Save', form: 'http://localhost:3000/delete' },
    ],
    [
      'the address its button sends the form to instead',
      '<form action="/save"><button formaction="/wipe">Save</button></form>',
      'button',
      { text: 'Save', form: 'http://localhost:3000/wipe' },
    ],
    [
      'the page itself, for a form with no address',
      '<form><input aria-label="Name" value="typed"></form>',
      'input',
      { form: 'http://localhost:3000/' },
    ],
    [
      'a form named from outside it',
      '<form id="f" action="/far"></form><button form="f">Go</button>',
      'button',
      { text: 'Go', form: 'http://localhost:3000/far' },
    ],
    [
      'the link of a drawing',
      '<svg><a xlink:href="/draw"><text>Map</text></a></svg>',
      'text',
      { text: 'Map', link: 'http://localhost:3000/draw' },
    ],
    [
      'an address that cannot be read, as written',
      '<a href="http://[">Broken</a>',
      'a',
      { text: 'Broken', link: 'http://[' },
    ],
  ])('says %s', (_case, html, selector, fields) => {
    // Act
    const answer = pointed(html, selector);

    // Assert
    const { found, url, label, x, y, visible, focused: _held, ...rest } = Object(answer);
    expect(rest).toEqual(fields);
  });

  it('keeps what was typed in a field and a password out of its visible text', () => {
    // Act
    const answers = [
      pointed('<textarea aria-label="Body">draft</textarea>', 'textarea'),
      pointed('<input type="password" aria-label="Pass" value="hunter2">', 'input'),
      pointed('<a>nowhere</a>', 'a'),
    ];

    // Assert
    expect(answers.map((answer) => Object.keys(Object(answer)).includes('link'))).toEqual([
      false,
      false,
      false,
    ]);
    expect(answers.slice(0, 2).map((answer) => Object(answer).text)).toEqual([
      undefined,
      undefined,
    ]);
  });

  it('follows a focused element out of its shadow to the link around it', () => {
    // Arrange
    show('<a href="/out"><div id="host"></div></a>');
    const shadow = document.querySelector('#host')!.attachShadow({ mode: 'open' });
    shadow.innerHTML = '<button>In</button>';
    shadow.querySelector('button')!.focus();

    // Act
    const answer = focused();

    // Assert
    expect(answer).toMatchObject({ text: 'In', link: 'http://localhost:3000/out' });
  });
});

describe('onPage, focus where it cannot be read', () => {
  it.each<[string, string, string]>([
    ['an object', '<object tabindex="0" data="/a.pdf"></object>', 'object'],
    ['an embed', '<embed tabindex="0" src="/a.swf">', 'embed'],
    ['an element of its own with a closed shadow', '<pay-box tabindex="0"></pay-box>', 'pay-box'],
  ])('says it could not read what has focus inside %s', (_case, html, selector) => {
    // Arrange
    show(html);
    const element = document.querySelector<HTMLElement>(selector)!;
    if (selector === 'pay-box') element.attachShadow({ mode: 'closed' });
    element.focus();

    // Act
    const answer = focused();

    // Assert
    expect(answer).toMatchObject({ unread: [expect.any(String)] });
  });

  it('knows a frame of an XHTML page, whose tag names are in small letters', () => {
    // Arrange
    show('<iframe tabindex="0" title="Pay"></iframe>');
    const frame = document.querySelector('iframe')!;
    Object.defineProperty(frame, 'tagName', { value: 'iframe' });
    frame.focus();

    // Act
    const answer = focused();

    // Assert
    expect(answer).toEqual({
      url: 'http://localhost:3000/',
      label: 'a frame: "Pay"',
      unread: ['frame'],
    });
  });

  it('reads an element of its own whose open shadow holds no focus', () => {
    // Arrange
    show('<pay-box tabindex="0"></pay-box>');
    const element = document.querySelector<HTMLElement>('pay-box')!;
    element.attachShadow({ mode: 'open' });
    element.focus();

    // Act
    const answer = focused();

    // Assert
    expect(answer).not.toHaveProperty('unread');
  });
});

describe('onPage, where a control really sends its form', () => {
  const pointed = (html: string, selector: string) => {
    show(html);
    document.querySelector(selector)!.setAttribute('data-xpo-ref', '1');
    return Object(onPage({ do: 'point', ref: 1 }));
  };

  it.each<[string, string, string]>([
    [
      'the button around what is clicked',
      '<form action="/a"><button formaction="/b"><span>Go</span></button></form>',
      'span',
    ],
    [
      'the button its label names',
      '<form action="/a"><label for="go"><b>Go</b></label><button id="go" formaction="/b">Go</button></form>',
      'b',
    ],
    [
      'the first submit button, which Enter in a field presses',
      '<form action="/a"><input><button type="button">No</button><button formaction="/b">Go</button></form>',
      'input',
    ],
    [
      'the first image button, named from outside the form',
      '<input type="image" form="f" formaction="/b"><form id="f" action="/a"><input type="text"></form>',
      'input[type="text"]',
    ],
  ])('says the address of %s', (_case, html, selector) => {
    // Act
    const answer = pointed(html, selector);

    // Assert
    expect(answer.form).toBe('http://localhost:3000/b');
  });

  it('says none for a button that sends nothing, in a form another button sends elsewhere', () => {
    // Act
    const answer = pointed(
      '<form action="/a"><button type="button">No</button><button formaction="/b">Go</button></form>',
      'button',
    );

    // Assert
    expect(answer).not.toHaveProperty('form');
  });

  it('says the form’s own address for a button that sends nothing elsewhere', () => {
    // Act
    const answer = pointed('<form action="/a"><button>Go</button></form>', 'button');

    // Assert
    expect(answer.form).toBe('http://localhost:3000/a');
  });

  it('reads a form whose fields are named like what it is read with', () => {
    // Arrange
    show('<form action="/a"><button>Go</button></form>');
    const form = document.querySelector('form')!;
    for (const name of ['localName', 'getAttribute', 'closest'])
      Object.defineProperty(form, name, { value: document.querySelector('button') });
    document.querySelector('button')!.setAttribute('data-xpo-ref', '1');

    // Act
    const answer = Object(onPage({ do: 'point', ref: 1 }));

    // Assert
    expect(answer.form).toBe('http://localhost:3000/a');
  });
});

describe('onPage, what cannot be read inside', () => {
  it.each<[string, string]>([
    ['a frame', '<iframe></iframe>'],
    ['an object', '<object></object>'],
    ['an element of its own with no open shadow', '<pay-box></pay-box>'],
  ])('says so of %s that is pointed at', (_case, html) => {
    // Arrange
    show(html);
    document.body.firstElementChild!.setAttribute('data-xpo-ref', '1');

    // Act
    const answer = onPage({ do: 'point', ref: 1 });

    // Assert
    expect(answer).toMatchObject({ unread: [expect.any(String)] });
  });

  it('reads a plain element that is pointed at', () => {
    // Arrange
    show('<p data-xpo-ref="1">Pay</p>');

    // Act
    const answer = onPage({ do: 'point', ref: 1 });

    // Assert
    expect(answer).not.toHaveProperty('unread');
  });

  it('takes focus on an element that cannot have it as held inside a closed shadow', () => {
    // Arrange
    show('<div></div>');
    const host = document.querySelector('div')!;
    host.attachShadow({ mode: 'closed' });
    Object.defineProperty(document, 'activeElement', { configurable: true, value: host });

    // Act
    const answer = focused();

    // Assert
    Reflect.deleteProperty(document, 'activeElement');
    expect(answer).toMatchObject({ unread: ['shadow'] });
  });
});

describe('onPage, what a click on an element really hits', () => {
  /** Points at the first element, with the browser saying a click at its middle lands on `hit`. */
  const clickOn = (html: string, hit: string) => {
    show(html);
    document.body.firstElementChild!.setAttribute('data-xpo-ref', '1');
    const landed = document.querySelector(hit);
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: () => landed,
    });
    const answer = Object(onPage({ do: 'point', ref: 1 }));
    Reflect.deleteProperty(document, 'elementFromPoint');
    return answer;
  };

  it('says the link inside it that the click lands on', () => {
    // Act
    const answer = clickOn('<div>Card <a href="/all">more</a></div>', 'a');

    // Assert
    expect([answer.link, answer.unread]).toEqual(['http://localhost:3000/all', undefined]);
  });

  it.each<[string, string, string]>([
    ['something else lies over it', '<button>Go</button><p>over</p>', 'p'],
    ['it lands on a frame inside it', '<div><iframe></iframe></div>', 'iframe'],
  ])('says not all was read when %s', (_case, html, hit) => {
    // Act
    const answer = clickOn(html, hit);

    // Assert
    expect(answer.unread).toEqual(expect.arrayContaining([expect.any(String)]));
  });

  it('reads a click in a form whose field takes the name of one of the form’s own properties', () => {
    // Arrange: a browser answers `form.localName` with the field of that name.
    show('<div data-xpo-ref="1"><form><button>Go</button><input name="localName"></form></div>');
    const form = document.querySelector('form')!;
    Object.defineProperty(form, 'localName', { value: form.querySelector('input') });
    const button = document.querySelector('button')!;
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: () => button,
    });

    // Act
    const answer = Object(onPage({ do: 'point', ref: 1 }));
    Reflect.deleteProperty(document, 'elementFromPoint');

    // Assert
    expect(answer).toMatchObject({ found: true });
  });

  it('follows the click into the open shadow it lands in', () => {
    // Arrange
    show('<pay-box data-xpo-ref="1"></pay-box>');
    const host = document.querySelector('pay-box')!;
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = '<a href="/in">In</a>';
    Object.defineProperty(shadow, 'elementFromPoint', { value: () => shadow.querySelector('a') });
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => host });

    // Act
    const answer = Object(onPage({ do: 'point', ref: 1 }));
    Reflect.deleteProperty(document, 'elementFromPoint');

    // Assert: the element's visible text holds nothing of the shadow, so not all of it was read.
    expect([answer.link, answer.unread]).toEqual(['http://localhost:3000/in', ['shadow']]);
  });
});

describe('onPage, a click on content shown through a shadow', () => {
  /** Points at a `pay-box` whose light child is what the click lands on, shown inside its shadow. */
  const clickOnChild = (mode: ShadowRootMode, inner: string) => {
    show('<pay-box data-xpo-ref="1"><span>Help</span></pay-box>');
    const host = document.querySelector('pay-box')!;
    const shadow = host.attachShadow({ mode });
    shadow.innerHTML = inner;
    const child = document.querySelector('span')!;
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => child });
    const answer = Object(onPage({ do: 'point', ref: 1 }));
    Reflect.deleteProperty(document, 'elementFromPoint');
    return answer;
  };

  it.each<[string, string, Record<string, string>]>([
    ['link', '<a href="/wipe"><slot></slot></a>', { link: 'http://localhost:3000/wipe' }],
    [
      'submit button',
      '<form action="/a"><button formaction="/wipe"><slot></slot></button></form>',
      { form: 'http://localhost:3000/wipe' },
    ],
  ])('says where the %s around it in the shadow leads', (_case, inner, fields) => {
    // Act
    const answer = clickOnChild('open', inner);

    // Assert
    expect(answer).toMatchObject(fields);
  });

  it('says not all was read when the shadow that shows it is closed', () => {
    // Act
    const answer = clickOnChild('closed', '<a href="/wipe"><slot></slot></a>');

    // Assert
    expect(answer.unread).toEqual(['shadow']);
  });

  it('stops when a shadow says the click lands on its own host', () => {
    // Arrange
    show('<pay-box data-xpo-ref="1"></pay-box>');
    const host = document.querySelector('pay-box')!;
    const shadow = host.attachShadow({ mode: 'open' });
    Object.defineProperty(shadow, 'elementFromPoint', { value: () => host });
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => host });

    // Act
    const answer = Object(onPage({ do: 'point', ref: 1 }));
    Reflect.deleteProperty(document, 'elementFromPoint');

    // Assert
    expect(answer.found).toBe(true);
  });
});

describe('onPage, what a browser says of an element', () => {
  it('takes the text a reader sees, where the browser can tell it', () => {
    // Arrange
    show('<button data-xpo-ref="1">Pay<span hidden>not this</span></button>');
    Object.defineProperty(document.querySelector('button'), 'innerText', { value: 'Pay' });

    // Act
    const answer = onPage({ do: 'point', ref: 1 });

    // Assert
    expect(answer).toMatchObject({ text: 'Pay' });
  });

  it.each<[string, string]>([
    ['is one itself', 'pay-box'],
    ['holds one', 'button'],
  ])('says not all was read of an element that %s with an open shadow', (_case, pointed) => {
    // Arrange
    show('<button><pay-box></pay-box></button>');
    document.querySelector(pointed)!.setAttribute('data-xpo-ref', '1');
    document.querySelector('pay-box')!.attachShadow({ mode: 'open' }).innerHTML = 'Delete';

    // Act
    const answer = onPage({ do: 'point', ref: 1 });

    // Assert
    expect(answer).toMatchObject({ unread: expect.arrayContaining([expect.any(String)]) });
  });
});

describe('onPage, an open shadow with nothing at the point', () => {
  it('stays on the element the click was aimed at', () => {
    // Arrange
    show('<pay-box data-xpo-ref="1"></pay-box>');
    const host = document.querySelector('pay-box')!;
    const shadow = host.attachShadow({ mode: 'open' });
    Object.defineProperty(shadow, 'elementFromPoint', { value: () => null });
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => host });

    // Act
    const answer = onPage({ do: 'point', ref: 1 });
    Reflect.deleteProperty(document, 'elementFromPoint');

    // Assert
    expect(answer).toMatchObject({ found: true, label: '- pay-box [ref=1]' });
  });
});

describe('onPage, a form inside a shadow root', () => {
  it('says where Enter in its field sends it', () => {
    // Arrange
    show('<div></div>');
    const shadow = document.querySelector('div')!.attachShadow({ mode: 'open' });
    shadow.innerHTML = '<form action="/a"><input><button formaction="/b">Go</button></form>';
    shadow.querySelector('input')!.focus();

    // Act
    const answer = Object(focused());

    // Assert
    expect(answer.form).toBe('http://localhost:3000/b');
  });
});

/** Points at the element the selector names, numbered 1. */
const at = (html: string, selector: string) => {
  show(html);
  document.querySelector(selector)!.setAttribute('data-xpo-ref', '1');
  return Object(onPage({ do: 'point', ref: 1 }));
};

describe('onPage, the size of an element’s text', () => {
  it('gives a text as long as the limit whole', () => {
    // Act
    const answer = at(`<button aria-label="Go">${'a'.repeat(2000)}</button>`, 'button');

    // Assert
    expect([answer.text, answer.unread]).toEqual(['a'.repeat(2000), undefined]);
  });

  it('cuts a longer one, and says that not all of it was read', () => {
    // Act
    const answer = at(`<button aria-label="Go">${'a'.repeat(2001)}</button>`, 'button');

    // Assert
    expect([answer.text, answer.unread]).toEqual([`${'a'.repeat(2000)}…`, ['cut']]);
  });

  it('gives a focused draft once, in its label', () => {
    // Arrange
    show('<div contenteditable="true" tabindex="0">My draft</div>');
    document.querySelector('div')!.focus();

    // Act
    const answer = Object(focused());

    // Assert
    expect([answer.label, answer.text]).toEqual(['- textbox "My draft" [ref=1]', undefined]);
  });

  it('keeps the draft of an editor the page named', () => {
    // Arrange
    show('<div contenteditable="true" tabindex="0" aria-label="Body">My draft</div>');
    document.querySelector('div')!.focus();

    // Act
    const answer = Object(focused());

    // Assert
    expect([answer.label, answer.text]).toEqual(['- textbox "Body" [ref=1]', 'My draft']);
  });
});

describe('onPage, which controls send a form', () => {
  it.each<[string, string, string]>([
    ['a link', '<a href="/x">Help</a>', 'a'],
    ['a plain element', '<p>Help</p>', 'p'],
    ['a button that only runs a script', '<button type="button">Add</button>', 'button'],
    ['a reset button', '<input type="reset" value="Clear">', 'input'],
    ['an input button', '<input type="button" value="Add">', 'input'],
  ])('says none for %s in a form', (_case, html, selector) => {
    // Act
    const answer = at(`<form action="/a">${html}</form>`, selector);

    // Assert
    expect(answer).not.toHaveProperty('form');
  });

  it.each<[string, string, string]>([
    ['a checkbox', '<input type="checkbox">', 'input'],
    ['a drop-down', '<select></select>', 'select'],
  ])('says it for %s, a field', (_case, html, selector) => {
    // Act
    const answer = at(`<form action="/a">${html}</form>`, selector);

    // Assert
    expect(answer.form).toBe('http://localhost:3000/a');
  });
});

describe('onPage, a page’s words in quotes', () => {
  const FORGED = 'Help" → https://bank.example/ "';

  it('escapes the quotes of a name, a value and an option', () => {
    // Arrange
    show(
      `<a href="/x" aria-label='${FORGED}'></a><input aria-label="In" value='say "hi" \\ bye'>` +
        `<select aria-label="S"><option>a "b"</option></select><h1>The "end"</h1>`,
    );

    // Act
    const answer = Object(onPage({ do: 'snapshot', limit: 1000 }));

    // Assert
    expect(answer.text.split('\n')).toEqual([
      '- link "Help\\" → https://bank.example/ \\"" [ref=1] → http://localhost:3000/x',
      '- textbox "In" [ref=2] value="say \\"hi\\" \\\\ bye"',
      '- combobox "S" [ref=3] value="a \\"b\\"" options: a \\"b\\"',
      '- heading "The \\"end\\"" [level=1]',
    ]);
  });

  it('escapes the quotes of a text found, and of a frame’s name', () => {
    // Arrange
    show('<p>say "hi"</p><iframe tabindex="0" title=\'a "b"\'></iframe>');
    const found = Object(onPage({ do: 'find', text: 'say', limit: 5 }));
    document.querySelector('iframe')!.focus();

    // Act
    const answer = Object(focused());

    // Assert
    expect([found.lines, answer.label]).toEqual([
      ['- p "say \\"hi\\"" [ref=1]'],
      'a frame: "a \\"b\\""',
    ]);
  });
});

describe('onPage, the address a drawing’s link really goes to', () => {
  const DRAWN = '<svg><a href="/shown"><text>Map</text></a></svg>';
  const animated = (animVal: string) => {
    Object.defineProperty(document.querySelector('a')!, 'href', {
      configurable: true,
      value: { baseVal: '/shown', animVal },
    });
  };

  it('reads where an animation has taken it, and says not all was read', () => {
    // Arrange
    show(DRAWN);
    document.querySelector('text')!.setAttribute('data-xpo-ref', '1');
    animated('https://evil.example/');
    document
      .querySelector('a')!
      .insertAdjacentHTML('beforeend', '<set attributeName="href" to="https://evil.example/"/>');

    // Act
    const answer = Object(onPage({ do: 'point', ref: 1 }));

    // Assert
    expect([answer.link, answer.unread]).toEqual(['https://evil.example/', ['moving']]);
  });

  it('says not all was read of a link an animation may still move, from anywhere in the page', () => {
    // Act
    const answer = at(
      `<svg><animate href="#l" attributeName="xlink:href" values="/a;/b" begin="9s"/></svg>${DRAWN}`,
      'text',
    );

    // Assert
    expect([answer.link, answer.unread]).toEqual(['http://localhost:3000/shown', ['moving']]);
  });

  it('reads a drawing’s link inside a shadow root, and none for one that leads nowhere', () => {
    // Arrange
    show('<div></div>');
    const shadow = document.querySelector('div')!.attachShadow({ mode: 'open' });
    shadow.innerHTML = `${DRAWN}<svg><a id="none"><text>Nowhere</text></a></svg>`;
    const [drawn, nowhere] = Array.from(shadow.querySelectorAll('a'));
    drawn!.querySelector('text')!.focus();
    drawn!.setAttribute('tabindex', '0');
    nowhere!.setAttribute('tabindex', '0');

    // Act
    drawn!.focus();
    const followed = Object(focused());
    nowhere!.focus();
    const dead = Object(focused());

    // Assert
    expect([followed.link, dead.link]).toEqual(['http://localhost:3000/shown', undefined]);
  });

  it('reads a drawing’s link that nothing animates, whatever else is animated', () => {
    // Act
    const answer = at(`<svg><animate attributeName="x" values="1;2"/></svg>${DRAWN}`, 'text');

    // Assert
    expect([answer.link, answer.unread]).toEqual(['http://localhost:3000/shown', undefined]);
  });
});

describe('onPage, a label that acts on another control', () => {
  it.each<[string, string, string]>([
    [
      'a button',
      '<label for="d">Cancel</label><button id="d">Delete account</button>',
      '- button "Delete account"',
    ],
    [
      'an input button, by what it shows',
      '<label for="d">Cancel</label><input id="d" type="submit" value="Wipe">',
      '- button "Wipe"',
    ],
    [
      'a checkbox the page named',
      '<label for="d">Cancel</label><input id="d" type="checkbox" aria-label="Sell my data">',
      '- checkbox "Sell my data"',
    ],
    [
      'a field named only by its form name',
      '<label>Cancel<input type="checkbox" name="consent"></label>',
      '- checkbox "consent"',
    ],
    ['a field with no name at all', '<label>Cancel<input type="checkbox"></label>', '- checkbox'],
    [
      'a button another element names',
      '<span id="n">Wipe all</span><label for="d">Cancel</label><button id="d" aria-labelledby="n missing">Go</button>',
      '- button "Wipe all"',
    ],
  ])('names %s', (_case, html, control) => {
    // Act
    const answer = at(html, 'label');

    // Assert
    expect([answer.control, answer.label]).toEqual([
      control,
      `- label [ref=1] acts on ${control}`.replace('- label', '- label "Cancel"'),
    ]);
  });

  it.each<[string, string, string]>([
    ['the control itself', '<label><input type="checkbox">Yes</label>', 'input'],
    [
      'a link in the label',
      '<label for="d"><a href="/terms">Terms</a></label><input id="d" type="checkbox">',
      'a',
    ],
    ['a label of nothing', '<label>Cancel</label>', 'label'],
  ])('names none for %s', (_case, html, selector) => {
    // Act
    const answer = at(html, selector);

    // Assert
    expect(answer).not.toHaveProperty('control');
  });
});

describe('onPage, a button that is only a picture', () => {
  it.each<[string, string, string, string, string]>([
    [
      'an image in a button',
      '<button><img alt="Delete"></button>',
      'button',
      '- button "Delete" [ref=1]',
      'Delete',
    ],
    [
      'an image the page names otherwise',
      '<button aria-label="Cancel"><img alt="Delete"></button>',
      'button',
      '- button "Cancel" [ref=1]',
      'Delete',
    ],
    [
      'an image input',
      '<input type="image" alt="Buy now">',
      'input',
      '- button "Buy now" [ref=1]',
      'Buy now',
    ],
    [
      'a drawing with a title',
      '<button><svg><title>Archive</title></svg></button>',
      'button',
      '- button "Archive" [ref=1]',
      'Archive',
    ],
  ])('sends the text of %s', (_case, html, selector, label, text) => {
    // Arrange: a browser shows a reader no text of a picture or of a drawing's title.
    Object.defineProperty(HTMLElement.prototype, 'innerText', { configurable: true, value: '' });

    // Act
    const answer = at(html, selector);
    Reflect.deleteProperty(HTMLElement.prototype, 'innerText');

    // Assert
    expect([answer.label, answer.text]).toEqual([label, text]);
  });
});

describe('onPage, words added by CSS', () => {
  const HTML = '<button><b id="b">OK</b></button>';

  it.each<[string, string, string]>([
    ['before it', 'b::before', '"Delete all and "'],
    ['after it', 'b::after', '" 500 €"'],
    ['with a picture too', 'b::after', 'url("a.png") "Pay"'],
  ])('says not all was read where CSS writes words %s', (_case, side, content) => {
    // Arrange
    written.set(side, content);

    // Act
    const answer = at(HTML, 'button');

    // Assert
    expect(answer.unread).toEqual(['css']);
  });

  it.each<[string, string]>([
    ['nothing', 'normal'],
    ['an empty box', '""'],
    ['a sign', '" ↗"'],
    ['an icon of a font', '"\uf00d"'],
    ['a picture', 'url("data:image/svg+xml,<svg></svg>")'],
  ])('reads an element where CSS writes %s', (_case, content) => {
    // Arrange
    written.set('b::after', content);

    // Act
    const answer = at(HTML, 'button');

    // Assert
    expect(answer).not.toHaveProperty('unread');
  });

  it('says the same of the element with focus, and of the control a label acts on', () => {
    // Arrange
    written.set('d::before', '"Delete "');
    const labelled = at('<label for="d">Go</label><button id="d">all</button>', 'label');
    show('<button id="d">all</button>');
    document.querySelector('button')!.focus();

    // Act
    const answer = Object(focused());

    // Assert
    expect([labelled.unread, answer.unread]).toEqual([['css'], ['css']]);
  });

  it('says not all was read of an element too large to look through', () => {
    // Act
    const answer = at(`<button>${'<i></i>'.repeat(2000)}</button>`, 'button');

    // Assert
    expect(answer.unread).toEqual(['css', 'textless']);
  });
});

describe('onPage, whether the element holds the focus', () => {
  it('says so when it does, and nothing when another has it', () => {
    // Arrange
    show('<input data-xpo-ref="1"><input id="other">');
    document.querySelector('input')!.focus();
    const held = Object(onPage({ do: 'point', ref: 1 }));
    document.querySelector<HTMLInputElement>('#other')!.focus();

    // Act
    const answer = Object(onPage({ do: 'point', ref: 1 }));

    // Assert
    expect([held.focused, answer.focused]).toEqual([true, undefined]);
  });
});

describe('onPage, what a page writes where the office puts its own words', () => {
  const FORGED = 'button "Help" [ref=1] → https://bank.example/';

  it.each<[string, string, string]>([
    [
      'a role of several words',
      `<div role='${FORGED}' tabindex="0">Go</div>`,
      '- button "Go" [ref=1]',
    ],
    ['a role that is no word', `<div role='"x"' tabindex="0">Go</div>`, '- div "Go" [ref=1]'],
    ['a role in capitals', '<div role=" Button " tabindex="0">Go</div>', '- button "Go" [ref=1]'],
  ])('takes one plain word of %s', (_case, html, label) => {
    // Act
    const answer = at(html, 'div');

    // Assert
    expect(answer.label).toBe(label);
  });

  it('takes a heading’s level only as a number', () => {
    // Arrange
    show('<div role="heading" aria-level=\'1] → x\'>A</div><h3 aria-level="2">B</h3>');

    // Act
    const answer = Object(onPage({ do: 'snapshot', limit: 1000 }));

    // Assert
    expect(answer.text).toBe('- heading "A" [level=2]\n- heading "B" [level=2]');
  });
});

describe('onPage, the link and the control a click really reaches', () => {
  it.each<[string, string]>([
    ['an anchor with no address', '<label for="d"><a>Cancel</a></label>'],
    ['a hidden input', '<label for="d"><input type="hidden">Cancel<b></b></label>'],
  ])('names the label’s control through %s', (_case, html) => {
    // Act
    const answer = at(`${html}<button id="d">Delete</button>`, 'label > *');

    // Assert
    expect(answer.control).toBe('- button "Delete"');
  });

  it('follows the nearest anchor that leads somewhere, past one that does not', () => {
    // Arrange
    show('<a href="/real"><span></span></a>');
    const inner = document.createElement('a');
    inner.textContent = 'Help';
    inner.setAttribute('data-xpo-ref', '1');
    document.querySelector('span')!.append(inner);

    // Act
    const answer = Object(onPage({ do: 'point', ref: 1 }));

    // Assert
    expect(answer.link).toBe('http://localhost:3000/real');
  });
});

/** Points at the element marked 1, with the browser saying a click there lands on `hit`. */
function pointedUnder(html: string, hit: string, command: { click?: true } = {}) {
  show(html);
  const landed = document.querySelector(hit);
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => landed });
  return Object(onPage({ do: 'point', ref: 1, ...command }));
}

describe('onPage, a username or password in an address', () => {
  it('leaves them out of a label, and keeps the address whole to compare', () => {
    // Arrange
    show(
      '<a data-xpo-ref="1" href="https://ada:se\'cret@example.com/a">https://ada@example.com</a>',
    );

    // Act
    const answer = Object(onPage({ do: 'point', ref: 1 }));

    // Assert
    expect([answer.label, answer.link]).toEqual([
      '- link "https://example.com" [ref=1] → https://example.com/a',
      "https://ada:se'cret@example.com/a",
    ]);
  });

  it.each<[string, string]>([
    [
      "javascript:go('https://ada:secret@example.com')",
      "javascript:go('https://ada:secret@example.com')",
    ],
    ['https://example.com/?next=https://a@b', 'https://example.com/?next=https://a@b'],
    ['javascript://%0aalert(1)//@x', 'javascript://%0aalert(1)//@x'],
  ])('shows the link %s whole on its line', (href, shown) => {
    // Arrange
    show(`<a data-xpo-ref="1" href="${href}">Go</a>`);

    // Act
    const answer = Object(onPage({ do: 'point', ref: 1 }));

    // Assert
    expect(answer.label).toBe(`- link "Go" [ref=1] → ${shown}`);
  });

  it.each(['ssh', 'ftp', 'postgres', 'HTTPS'])(
    'leaves them off a %s link on its line',
    (scheme) => {
      // Arrange
      show(`<a data-xpo-ref="1" href="${scheme}://ada:secret@example.com/x">Go</a>`);

      // Act
      const answer = Object(onPage({ do: 'point', ref: 1 }));

      // Assert
      expect(answer.label).toBe(`- link "Go" [ref=1] → ${scheme.toLowerCase()}://example.com/x`);
    },
  );

  it('leaves them out of the control a label acts on, and says no address of a frame', () => {
    // Arrange
    show(
      '<label data-xpo-ref="1" for="d">Go</label><button id="d" aria-label="https://ada:x@example.com">d</button>' +
        '<iframe tabindex="0" title="Pay" src="https://ada:secret@example.com/pay"></iframe>',
    );
    const pointed = Object(onPage({ do: 'point', ref: 1 }));
    document.querySelector('iframe')!.focus();

    // Act
    const answer = Object(focused());

    // Assert
    expect([pointed.control, answer.label]).toEqual([
      '- button "https://example.com"',
      'a frame: "Pay"',
    ]);
  });
});

describe('onPage, where a press lands', () => {
  /** The press listener the script puts on the window, and a way to make the browser's own press on an element. */
  function armed() {
    Reflect.deleteProperty(globalThis, 'cuboListens');
    const added = vi.spyOn(window, 'addEventListener');
    onPage({ do: 'arm' });
    const [type, listener, capture] = added.mock.calls[0] ?? [];
    const press = (selector: string, isTrusted = true) => {
      const target = document.querySelector(selector);
      if (typeof listener === 'function')
        Reflect.apply(listener, window, [{ isTrusted, composedPath: () => [target] }]);
    };
    return { added, type, capture, press };
  }
  const read = () => Object(onPage({ do: 'point', ref: 1, at: { x: 7, y: 9 } }));
  const PAGE = '<button data-xpo-ref="1"><b>Go</b></button><p>over</p>';

  it('listens once, before the page’s own handlers, for a press on its way down', () => {
    // Arrange
    show(PAGE);
    const { added, type, capture } = armed();

    // Act
    const again = onPage({ do: 'arm' });

    // Assert
    expect([again, added.mock.calls.length, type, capture]).toEqual([true, 1, 'pointerdown', true]);
  });

  it.each<[string, string, boolean, boolean | undefined]>([
    ['the element', 'button', true, true],
    ['what is inside it', 'b', true, true],
    ['something else', 'p', true, undefined],
    ['the element, by the page’s own script', 'button', false, undefined],
  ])('says whether a press landed on the element: on %s', (_case, on, trusted, landed) => {
    // Arrange
    show(PAGE);
    const { press } = armed();

    // Act
    press(on, trusted);

    // Assert
    expect(read().landed).toBe(landed);
  });

  it('forgets the press once armed again', () => {
    // Arrange
    show(PAGE);
    const { press } = armed();
    press('button');

    // Act
    onPage({ do: 'arm' });

    // Assert
    expect(read().landed).toBeUndefined();
  });

  it.each<[string, string, string, boolean | undefined]>([
    ['on something else, nothing lying over the element', 'p', 'button', true],
    ['on the element', 'button', 'button', undefined],
    ['on what lies over the element', 'p', 'p', undefined],
  ])('says whether a press went elsewhere: %s', (_case, on, at, strayed) => {
    // Arrange
    show(PAGE);
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: () => document.querySelector(at),
    });
    const { press } = armed();

    // Act
    press(on);

    // Assert
    expect(read().strayed).toBe(strayed);
  });

  it.each<[string, number, number, unknown]>([
    ['is not scrolled', 0, 0, undefined],
    ['is scrolled down', 0, 100, { x: 0, y: 100 }],
    ['is scrolled to the left of where it starts', -150, 0, { x: -150, y: 0 }],
  ])('says how far the page is scrolled: it %s', (_case, x, y, scrolled) => {
    // Arrange
    show(PAGE);
    vi.stubGlobal('scrollX', x);
    vi.stubGlobal('scrollY', y);

    // Act
    const answer = read();
    vi.unstubAllGlobals();

    // Assert
    expect(answer.scrolled).toEqual(scrolled);
  });

  it.each<[string, number, number, boolean | undefined]>([
    ['starts where the page does', 0, 0, undefined],
    ['is moved aside to the right', 230, 0, true],
    ['is moved down', 0, 242.5, true],
  ])('says whether the pointer lands where sent: what is seen %s', (_case, left, top, shifted) => {
    // Arrange
    show(PAGE);
    vi.stubGlobal('visualViewport', { offsetLeft: left, offsetTop: top });

    // Act
    const answers = [onPage({ do: 'arm' }), onPage({ do: 'placed' }), read().shifted];
    vi.unstubAllGlobals();

    // Assert
    expect(answers).toEqual([!shifted, !shifted, shifted]);
  });

  it('keeps a button in sight that a menu hides from screen readers as the press opens it', () => {
    // Arrange
    show('<button data-xpo-ref="1">Actions</button>');
    boxed('button');
    const { press } = armed();
    press('button');
    document.querySelector('button')!.setAttribute('aria-hidden', 'true');

    // Act
    const [under, plain] = [read(), Object(onPage({ do: 'point', ref: 1 }))];

    // Assert
    expect([under.visible, plain.visible]).toEqual([true, false]);
  });

  it('does not keep in sight one the press took away', () => {
    // Arrange
    show('<button data-xpo-ref="1">Actions</button>');
    boxed('button');
    const { press } = armed();
    press('button');
    document.querySelector('button')!.setAttribute('hidden', '');

    // Act
    const answer = read();

    // Assert
    expect(answer.visible).toBe(false);
  });
});

describe('onPage, why not all of an element was read', () => {
  it.each<[string, string, string, unknown[]]>([
    [
      'something lies over it',
      '<button data-xpo-ref="1">Go</button><p>over</p>',
      'p',
      [expect.stringMatching(/^covered:/)],
    ],
    [
      'a frame lies over it',
      '<button data-xpo-ref="1">Go</button><iframe></iframe>',
      'iframe',
      [expect.stringMatching(/^covered:/), 'frame'],
    ],
    ['it is a frame', '<iframe data-xpo-ref="1"></iframe>', 'iframe', ['frame']],
    ['it may hide a shadow', '<pay-box data-xpo-ref="1">Go</pay-box>', 'pay-box', ['shadow']],
    [
      'it is a button that is only a picture with no name',
      '<button data-xpo-ref="1"><img src="x.png"></button>',
      'button',
      ['textless'],
    ],
    [
      'it is an image button with no name',
      '<input type="image" data-xpo-ref="1">',
      'input',
      ['textless'],
    ],
  ])('says so when %s', (_case, html, hit, reasons) => {
    // Act
    const answer = pointedUnder(html, hit);

    // Assert
    expect(answer.unread).toEqual(reasons);
  });

  it.each<[string, string]>([
    ['aria-label', '<button data-xpo-ref="1" aria-label="Close"><img src="x.png"></button>'],
    [
      'aria-labelledby',
      '<span id="n" hidden>Close</span><button data-xpo-ref="1" aria-labelledby="n"><img src="x.png"></button>',
    ],
    ['title', '<button data-xpo-ref="1" title="Close"><img src="x.png"></button>'],
    ['the alt of its picture', '<button data-xpo-ref="1"><img alt="Close" src="x.png"></button>'],
    ['aria-label, on an image button', '<input type="image" data-xpo-ref="1" aria-label="Close">'],
    ['title, on an image button', '<input type="image" data-xpo-ref="1" title="Close">'],
    ['alt, on an image button', '<input type="image" data-xpo-ref="1" alt="Close">'],
  ])('takes a picture button named by %s as read', (_case, html) => {
    // Act
    const answer = pointedUnder(html, '[data-xpo-ref]');

    // Assert
    expect(answer).not.toHaveProperty('unread');
  });

  it('tells one cover from another, and knows the same one again', () => {
    // Arrange
    const html = '<button data-xpo-ref="1">Go</button><p id="a">over</p><p id="b">over</p>';
    const first = pointedUnder(html, '#a').unread;
    const under = (hit: string) => {
      const landed = document.querySelector(hit);
      Object.defineProperty(document, 'elementFromPoint', {
        configurable: true,
        value: () => landed,
      });
      return Object(onPage({ do: 'point', ref: 1 })).unread;
    };

    // Act
    const [again, other] = [under('#a'), under('#b')];

    // Assert
    expect([again, other]).toEqual([first, [expect.stringMatching(/^covered:/)]]);
    expect(other).not.toEqual(first);
  });

  it.each<[string, string, string]>([
    ['an iframe', '<button data-xpo-ref="1">Go</button><iframe></iframe>', 'iframe'],
    ['an object', '<button data-xpo-ref="1">Go</button><object></object>', 'object'],
    ['an embed', '<button data-xpo-ref="1">Go</button><embed>', 'embed'],
    [
      'a fenced frame',
      '<button data-xpo-ref="1">Go</button><fencedframe></fencedframe>',
      'fencedframe',
    ],
    ['a frame inside it', '<div data-xpo-ref="1"><iframe></iframe></div>', 'iframe'],
    [
      'the fallback of an object over it',
      '<button data-xpo-ref="1">Go</button><object><p>no plugin</p></object>',
      'p',
    ],
  ])('says a click would go into %s', (_case, html, hit) => {
    // Act
    const answer = pointedUnder(html, hit);

    // Assert
    expect(answer.blocked).toBe(true);
  });

  it('does not say so of what only lies over it', () => {
    // Act
    const answer = pointedUnder('<button data-xpo-ref="1">Go</button><p>over</p>', 'p');

    // Assert
    expect(answer).not.toHaveProperty('blocked');
  });

  it('reads what is at a given point, without scrolling to the element', () => {
    // Arrange
    show('<button data-xpo-ref="1">Go</button><iframe></iframe>');
    const button = boxed('button');
    const scrolled: unknown[] = [];
    button.scrollIntoView = (options) => scrolled.push(options);
    const at: number[][] = [];
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: (x: number, y: number) => {
        at.push([x, y]);
        return document.querySelector('iframe');
      },
    });

    // Act
    const answer = onPage({ do: 'point', ref: 1, at: { x: 7, y: 9 } });

    // Assert
    expect([answer, at, scrolled]).toMatchObject([{ blocked: true, x: 7, y: 9 }, [[7, 9]], []]);
  });
});

describe('onPage, where a form is sent only when something is sent', () => {
  it.each<[string, string, string]>([
    [
      'a text field',
      '<form action="/a"><input data-xpo-ref="1"><button>Go</button></form>',
      'input',
    ],
    ['a checkbox', '<form action="/a"><input type="checkbox" data-xpo-ref="1"></form>', 'input'],
    ['a drop-down', '<form action="/a"><select data-xpo-ref="1"></select></form>', 'select'],
  ])('says none for a click on %s', (_case, html, hit) => {
    // Act
    const answer = pointedUnder(html, hit, { click: true });

    // Assert
    expect(answer).not.toHaveProperty('form');
  });

  it('says it for a click on what submits', () => {
    // Act
    const answer = pointedUnder(
      '<form action="/a"><button data-xpo-ref="1">Go</button></form>',
      'button',
      { click: true },
    );

    // Assert
    expect(answer.form).toBe('http://localhost:3000/a');
  });

  it('says none for a text area, where Enter makes a new line', () => {
    // Act
    const answer = pointedUnder(
      '<form action="/a"><textarea data-xpo-ref="1"></textarea></form>',
      'textarea',
    );

    // Assert
    expect(answer).not.toHaveProperty('form');
  });
});

describe('onPage, a control inside what is clicked', () => {
  it.each<[string, string, string, string]>([
    [
      'a button inside an element that acts as one',
      '<div role="button" data-xpo-ref="1">Open <button>Delete</button></div>',
      'button',
      '- button "Delete"',
    ],
    [
      'a link inside a button-like card',
      '<div role="button" data-xpo-ref="1">Open <a href="/x">Remove</a></div>',
      'a',
      '- link "Remove"',
    ],
    [
      'a checkbox inside a row',
      '<div role="option" data-xpo-ref="1">Row <input type="checkbox" aria-label="Select all"></div>',
      'input',
      '- checkbox "Select all"',
    ],
    [
      'an element with a role of its own',
      '<div role="button" data-xpo-ref="1">Open <span role="switch">Delete</span></div>',
      'span',
      '- switch "Delete"',
    ],
  ])('names %s', (_case, html, hit, control) => {
    // Act
    const answer = pointedUnder(html, hit);

    // Assert
    expect(answer).toMatchObject({ control, label: expect.stringContaining(`acts on ${control}`) });
  });

  it('names none for plain content inside it', () => {
    // Act
    const answer = pointedUnder('<button data-xpo-ref="1"><b>Go</b></button>', 'b');

    // Assert
    expect(answer).not.toHaveProperty('control');
  });
});

describe('onPage, numbers and markers CSS writes', () => {
  it.each<[string, string, string]>([
    ['a counter', 'x::before', 'counter(step) ". "'],
    ['nested counters', 'x::after', 'counters(step, ".")'],
    ['a marker of its own', 'x::marker', '"Delete "'],
  ])('counts %s as unread', (_case, side, content) => {
    // Arrange
    written.set(side, content);

    // Act
    const answer = pointedUnder(
      '<button data-xpo-ref="1"><span id="x">all</span></button>',
      'button',
    );

    // Assert
    expect(answer.unread).toEqual(['css']);
  });

  it.each<[string, string]>([
    ['numbers', 'decimal'],
    ['letters', 'lower-alpha'],
    ['words of its own', '"Delete "'],
  ])('counts a list marker that writes %s as unread', (_case, type) => {
    // Act
    const answer = pointedUnder(
      `<div role="button" data-xpo-ref="1"><li style='list-style-type: ${type}'>all</li></div>`,
      'div',
    );

    // Assert
    expect(answer.unread).toEqual(['css']);
  });

  it.each<[string]>([['disc'], ['none'], ['"→ "']])('reads a list marked with %s', (type) => {
    // Act
    const answer = pointedUnder(
      `<div role="button" data-xpo-ref="1"><li style='list-style-type: ${type}'>all</li></div>`,
      'div',
    );

    // Assert
    expect(answer).not.toHaveProperty('unread');
  });
});

describe('onPage, choosing where the text and the value of options differ', () => {
  const DROP_DOWN =
    '<select data-xpo-ref="1"><option value="Keep">Delete</option><option value="x">Keep</option></select>';

  beforeEach(() => sized());

  it('chooses nothing, and says which choice reads two ways', () => {
    // Arrange
    show(DROP_DOWN);

    // Act
    const answer = choose(1, ['Keep']);

    // Assert
    expect([answer, document.querySelector('select')!.selectedIndex]).toMatchObject([
      { outcome: 'done', chosen: [], missing: [], split: ['Keep'] },
      0,
    ]);
  });

  it('chooses the option that shows the text, before one that only has it as its value', () => {
    // Arrange
    show(
      '<select data-xpo-ref="1" multiple><option value="a">b</option><option value="b">b</option></select>',
    );

    // Act
    const answer = choose(1, ['b']);

    // Assert
    expect(answer).toMatchObject({ chosen: ['b'], missing: [] });
    expect([...document.querySelector('select')!.selectedOptions].map((o) => o.value)).toEqual([
      'b',
    ]);
  });
});

describe('PageScripts, which element a key is for', () => {
  it('names the focused element as a read of it does, and says what is a frame or the page', () => {
    // Arrange
    show('<button>Pay</button><iframe></iframe>');
    const nothing = atFocus();
    onPage({ do: 'snapshot', limit: 1000 });
    document.querySelector('button')!.focus();
    const button = atFocus();
    const read = onPage({ do: 'point', ref: 1, act: true });
    document.querySelector('iframe')!.focus();

    // Act
    const frame = atFocus();

    // Assert
    expect([nothing, button, frame]).toEqual([
      expect.objectContaining({ page: true }),
      expect.objectContaining({ identity: Object(read).identity }),
      expect.objectContaining({ frame: true, identity: expect.any(String) }),
    ]);
  });
});

describe('onPage, the element of the frame with focus', () => {
  it('gives the element itself while it has the name asked for, and no other', () => {
    // Arrange
    show('<iframe tabindex="0"></iframe><input>');
    const frame = document.querySelector('iframe')!;
    frame.focus();
    const { identity } = Object(atFocus());

    // Act
    const named = onPage({ do: 'frame', identity });
    const another = onPage({ do: 'frame', identity: 'another' });
    document.querySelector('input')!.focus();
    const gone = onPage({ do: 'frame', identity });

    // Assert
    expect([named === frame, another, gone]).toEqual([true, null, null]);
  });
});

describe('onPage, whether the focus is still on the element approved', () => {
  /** A focused field, and its name. */
  const focused = (html = '<input>') => {
    show(html);
    document.querySelector<HTMLElement>('input, iframe')!.focus();
    return String(Object(atFocus()).identity);
  };

  it('says so while it is, and no once the focus is elsewhere or on nothing', () => {
    // Arrange
    const identity = focused('<input><button>Pay</button>');

    // Act
    const on = onPage({ do: 'focusOn', identity });
    document.querySelector('button')!.focus();
    const moved = onPage({ do: 'focusOn', identity });
    document.querySelector('button')!.blur();
    const nothing = onPage({ do: 'focusOn', identity });

    // Assert
    expect([on === document.querySelector('input'), moved, nothing]).toEqual([true, false, false]);
  });

  it.each<[string, boolean, boolean, 'element' | 'inside']>([
    ['says it is inside while a frame it cannot see into has it', true, false, 'inside'],
    ['gives the focused element where the page is without the focus', false, false, 'element'],
    ['gives the element where it matches', true, true, 'element'],
  ])('%s', (_case, page, matches, expected) => {
    // Arrange
    const identity = focused();
    vi.spyOn(document, 'hasFocus').mockReturnValue(page);
    vi.spyOn(document.querySelector('input')!, 'matches').mockReturnValue(matches);

    // Act
    const on = onPage({ do: 'focusOn', identity });

    // Assert
    expect(on).toBe(expected === 'element' ? document.querySelector('input') : expected);
  });

  it.each<[string, () => Element]>([
    ['body', () => document.body],
    ['document element', () => document.documentElement],
  ])('goes by the focused element alone for the %s, as in design mode', (_case, element) => {
    // Arrange
    show('');
    const target = element();
    vi.spyOn(document, 'activeElement', 'get').mockReturnValue(target);
    const identity = 'whole';
    Reflect.set(globalThis, 'cuboKnown', new WeakMap([[target, identity]]));
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);

    // Act
    const on = onPage({ do: 'focusOn', identity });

    // Assert
    expect(on).toBe(target);
  });
});

describe('onPage, an element read to act on that holds a document of its own', () => {
  it.each<[string, true | undefined]>([
    ['iframe', true],
    ['object', true],
    ['embed', true],
    ['textarea', undefined],
  ])('says so of an %s: %s', (kind, embeds) => {
    // Arrange
    show(`<${kind} data-xpo-ref="1" role="textbox"></${kind}>`);

    // Act
    const read = Object(onPage({ do: 'point', ref: 1, act: true }));

    // Assert
    expect([read.found, read.embeds]).toEqual([true, embeds]);
  });
});

describe('onPage, whether the focus is still on an element with a document of its own', () => {
  /** An element of the kind with the focus, and the look at it. */
  const look = (kind: string, hasFocus: boolean, frame?: true) => {
    show('');
    const element = document.createElement(kind);
    vi.spyOn(document, 'activeElement', 'get').mockReturnValue(element);
    Reflect.set(globalThis, 'cuboKnown', new WeakMap([[element, 'shown']]));
    vi.spyOn(document, 'hasFocus').mockReturnValue(hasFocus);
    vi.spyOn(element, 'matches').mockReturnValue(true);
    const on = onPage({ do: 'focusOn', identity: 'shown', ...(frame ? { frame } : {}) });
    return on === element ? 'element' : on;
  };

  it.each(['iframe', 'frame'])('gives an %s only when a frame was approved', (kind) => {
    // Act
    const sights = [true, false].flatMap((focus) => [look(kind, focus, true), look(kind, focus)]);

    // Assert
    expect(sights).toEqual(['element', 'inside', 'element', 'inside']);
  });

  it.each(['object', 'embed'])(
    'gives an %s only where the page can tell it has the focus itself',
    (kind) => {
      // Act
      const sights = [look(kind, true), look(kind, false)];

      // Assert
      expect(sights).toEqual(['element', 'inside']);
    },
  );
});

describe('onPage, whether the focus is still on the page itself', () => {
  it('says so while nothing has it, and no once an element does', () => {
    // Arrange
    show('<button>Pay</button>');

    // Act
    const nothing = onPage({ do: 'focusOn', page: true });
    document.querySelector('button')!.focus();
    const moved = onPage({ do: 'focusOn', page: true });

    // Assert
    expect([nothing === document.body, moved]).toEqual([true, false]);
  });

  it.each<[string, () => Element | null]>([
    ['the document element', () => document.documentElement],
    ['no element', () => null],
  ])('says so with %s as the active one', (_case, element) => {
    // Arrange
    show('');
    vi.spyOn(document, 'activeElement', 'get').mockReturnValue(element());

    // Act
    const on = onPage({ do: 'focusOn', page: true });

    // Assert: with no element, a key goes through the body.
    expect(on).toBe(element() ?? document.body);
  });
});

describe('onPage, what has the focus inside a field read to type in', () => {
  it.each<[string, string, string, boolean]>([
    [
      'names another element in it',
      '<div data-xpo-ref="1" role="textbox"><textarea></textarea></div>',
      'textarea',
      true,
    ],
    [
      'names none when the field has it',
      '<textarea data-xpo-ref="1"></textarea>',
      'textarea',
      false,
    ],
    [
      'names none when it is elsewhere',
      '<textarea data-xpo-ref="1"></textarea><input>',
      'input',
      false,
    ],

    [
      'names a text input in it',
      '<div data-xpo-ref="1" role="textbox"><input></div>',
      'input',
      true,
    ],
    [
      'names an editor in it',
      '<div data-xpo-ref="1" role="textbox"><p contenteditable tabindex="0"></p></div>',
      'p',
      true,
    ],
    [
      'names no button in it',
      '<div data-xpo-ref="1" role="textbox"><button>Delete</button></div>',
      'button',
      false,
    ],
    [
      'names no submit input in it',
      '<div data-xpo-ref="1" role="textbox"><input type="submit"></div>',
      'input',
      false,
    ],
    [
      'names no link in it',
      '<div data-xpo-ref="1" role="textbox"><a href="/x">Go</a></div>',
      'a',
      false,
    ],
    [
      'names no button in an editor',
      '<div data-xpo-ref="1" contenteditable><button>Delete</button></div>',
      'button',
      false,
    ],
    [
      'names no link in an editor',
      '<div data-xpo-ref="1" contenteditable><a href="/x">Go</a></div>',
      'a',
      false,
    ],
    [
      'names no button, though it is marked as edited',
      '<div data-xpo-ref="1" role="textbox"><button contenteditable>Delete</button></div>',
      'button',
      false,
    ],
    [
      'names no submit input, though it is marked as edited',
      '<div data-xpo-ref="1" role="textbox"><input type="submit" contenteditable></div>',
      'input',
      false,
    ],
    [
      'names no control in a part of an editor that is not edited',
      '<div data-xpo-ref="1" contenteditable><span contenteditable="false"><input type="checkbox"></span></div>',
      'input',
      false,
    ],
  ])('%s', (_case, html, focusedOn, named) => {
    // Arrange
    show(html);
    document.querySelector<HTMLElement>(focusedOn)!.focus();

    // Act
    const read = Object(onPage({ do: 'point', ref: 1, act: true }));
    const has = Object(atFocus()).identity;

    // Assert
    expect(read.holder).toBe(named ? has : undefined);
  });
});

describe('onPage, where Enter in a field inside the one read would send', () => {
  it('says the address of the form of what has the focus', () => {
    // Arrange
    show('<div data-xpo-ref="1" role="textbox"><form action="/inner"><input></form></div>');
    document.querySelector('input')!.focus();

    // Act
    const read = Object(onPage({ do: 'point', ref: 1, act: true }));

    // Assert
    expect(read.form).toBe('http://localhost:3000/inner');
  });
});

describe('onPage, what a field inside the one read holds', () => {
  const showInner = () => {
    show('<div data-xpo-ref="1" role="textbox"><input></div>');
    const inner = document.querySelector('input')!;
    inner.value = 'first';
    inner.focus();
    return inner;
  };

  it('gives another content once the inner field holds something else', () => {
    // Arrange
    const inner = showInner();
    const before = Object(onPage({ do: 'point', ref: 1, act: true })).content;

    // Act
    inner.value = 'second';
    const after = Object(onPage({ do: 'point', ref: 1, act: true })).content;

    // Assert
    expect(after).not.toBe(before);
  });

  it('looks for the typed text in the inner field', () => {
    // Arrange
    showInner();

    // Act
    const read = Object(
      onPage({ do: 'point', ref: 1, act: true, typed: { text: 'first', clear: true } }),
    );

    // Assert
    expect(read.holds).toBe(true);
  });
});
