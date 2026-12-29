/// <reference lib="dom" />
import { ADDRESS_LOGIN } from '@cubo/contract/kernel/AddressLogin';
import { Injectable } from '@nestjs/common';

/** What the web tools ask a page to do; `onPage` does it inside the page. */
export type PageCommand =
  | { readonly do: 'snapshot'; readonly limit: number }
  | { readonly do: 'read'; readonly limit: number }
  | { readonly do: 'find'; readonly text: string; readonly limit: number }
  | {
      readonly do: 'point';
      readonly ref: number;
      /** A click: a form's address is said only when what is clicked sends it. */
      readonly click?: true;
      /** Read what is at this point, as it is, without scrolling to the element. */
      readonly at?: { readonly x: number; readonly y: number };
      /** Before typing or choosing: also gives the element's fingerprint, and whether a script can fill it. */
      readonly act?: true;
      /** After the browser typed: what it was asked to put there, to say whether the element holds it. */
      readonly typed?: { readonly text: string; readonly clear: boolean };
    }
  /** Forgets where the last press landed, so the next one is recorded; says whether the page is still `placed`. */
  | { readonly do: 'arm' }
  /** Whether what is seen of the page starts where the page does, so the pointer lands where it is sent. */
  | { readonly do: 'placed' }
  | { readonly do: 'focus'; readonly ref: number; readonly clear: boolean }
  /** Focuses a plain or date-like field and puts the text in it, when it still is what `fingerprint` was taken from. */
  | {
      readonly do: 'fill';
      readonly ref: number;
      readonly text: string;
      readonly clear: boolean;
      readonly fingerprint: string | undefined;
    }
  /** Chooses in a drop-down, when it still is what `fingerprint` was taken from. */
  | {
      readonly do: 'select';
      readonly ref: number;
      readonly values: readonly string[];
      readonly fingerprint: string | undefined;
    }
  | { readonly do: 'contains'; readonly text: string }
  | { readonly do: 'focused'; readonly limit: number }
  /**
   * Whether the focus is on the element of this name, or on the page itself, as far as the page can tell: asked as
   * text or a key is about to be sent. Gives the element the key would go through when it is, and 'inside' when it is
   * the focused element and what has the focus is within it, where no script sees. A frame is a yes only when `frame`
   * says that one was approved.
   */
  | { readonly do: 'focusOn'; readonly identity: string; readonly frame?: true }
  | { readonly do: 'focusOn'; readonly page: true }
  /** Gives the element with the focus itself, when it is still the one of this name. */
  | { readonly do: 'frame'; readonly identity: string }
  | { readonly do: 'ready' };

/** The scripts the web tools send the floor browser's pages. */
@Injectable()
export class PageScripts {
  /** The script that runs a command on a page: `onPage`'s own source, called with the command. */
  script(command: PageCommand): string {
    // The page can import nothing, so what the script shares with the office is sent with the call.
    const login = JSON.stringify(ADDRESS_LOGIN.source);
    return `(${this.onPage.toString()})(${JSON.stringify(command)}, ${login})`;
  }

  /**
   * Runs inside the floor browser's page, so it is sent as its own source text: it must use nothing from outside itself,
   * no imports and no helpers of this module. Elements the agent may act on are marked with a number, `[ref=N]`, kept
   * on the element itself so a later command finds it again.
   */
  readonly onPage = (command: PageCommand, login: string): unknown => {
    const REF = 'data-xpo-ref';
    const ACTIONABLE = [
      'link',
      'button',
      'checkbox',
      'radio',
      'combobox',
      'listbox',
      'textbox',
      'searchbox',
      'slider',
      'spinbutton',
      'switch',
      'tab',
      'menuitem',
      'menuitemcheckbox',
      'menuitemradio',
      'option',
      'treeitem',
    ];
    const SKIPPED = ['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'svg'];
    /**
     * The plain elements a page can give a shadow of their own; none of them takes focus by itself.
     * `ChromeBrowserEngines.ts` has its own `SHADOW_HOSTS`, which differs from this one only by `body`.
     */
    const SHADOW_HOSTS = [
      'article',
      'aside',
      'blockquote',
      'div',
      'footer',
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'header',
      'main',
      'nav',
      'p',
      'section',
      'span',
    ];
    /** The longest text of an element that is sent; a longer one is cut, and was not read whole. */
    const SEEN_TEXT = 2000;
    /** The most elements looked through for words CSS writes; a larger one was not read whole. */
    const STYLED = 2000;
    /** The elements that hold a document of their own, which takes the clicks made on it. */
    const FRAMES = ['iframe', 'frame', 'fencedframe', 'object', 'embed'];
    /** The kinds of input whose text the browser's editing command can put in; dates, ranges and colours it cannot. */
    const FILLED = ['text', 'password', 'email', 'number', 'search', 'tel', 'url'];
    /** The kinds of input whose value is set whole, each with what it takes. */
    const SET: Readonly<Record<string, (field: HTMLInputElement) => string>> = {
      date: () => 'YYYY-MM-DD, as 2026-12-31',
      time: () => 'HH:MM in 24 hours, as 14:30',
      month: () => 'YYYY-MM, as 2026-03',
      week: () => 'YYYY-Www, as 2026-W05',
      'datetime-local': () => 'YYYY-MM-DDTHH:MM, as 2026-12-31T14:30',
      color: () => '#rrggbb, as #ff8800',
      // Numbers of the page's, never its words.
      range: (field) => {
        const bound = (written: string, otherwise: number) =>
          written && Number.isFinite(Number(written)) ? Number(written) : otherwise;
        const steps =
          field.step.toLowerCase() === 'any' ? '' : ` in steps of ${bound(field.step, 1)}`;
        return `a number from ${bound(field.min, 0)} to ${bound(field.max, 100)}${steps}`;
      },
    };
    /** List markers that are only a sign. */
    const MARKS = ['', 'none', 'disc', 'circle', 'square', 'disclosure-open', 'disclosure-closed'];
    const root = document.body ?? document.documentElement;
    const squash = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();
    const clip = (text: string, limit: number) =>
      text.length > limit ? `${text.slice(0, limit)}\n[… cut at ${limit} characters]` : text;
    // A page's words go inside quotes on the card: none of their own may end them.
    const escaped = (text: string) => text.replace(/["\\]/g, '\\$&');
    const quoted = (text: string) => `"${escaped(text)}"`;
    /** What a card may show of a line with an address in it: never a username or password. */
    // Looked for from the "://": a search from each letter of a scheme takes far too long on a long run of letters.
    const unsigned = (text: string) => text.replace(/([a-z\d+.-]:\/\/)[^\s/?#\\"]*@/gi, '$1');
    const page = { title: document.title, url: location.href };

    /** Whether the page shows nothing of an element to a person looking. */
    const unshown = (element: Element): boolean => {
      if (element.hasAttribute('hidden')) return true;
      const style = getComputedStyle(element);
      return style.display === 'none' || style.visibility === 'hidden';
    };
    const hidden = (element: Element): boolean =>
      element.getAttribute('aria-hidden') === 'true' || unshown(element);

    const roleOf = (element: Element): string | undefined => {
      // A role goes on the card outside any quotes, so only a plain word of the page's is taken: the first, as ARIA does.
      const role = squash(element.getAttribute('role')).split(' ')[0]!.toLowerCase();
      if (/^[a-z]+$/.test(role)) return role;
      const tag = element.tagName.toLowerCase();
      if (/^h[1-6]$/.test(tag)) return 'heading';
      if (element instanceof HTMLAnchorElement)
        return element.hasAttribute('href') ? 'link' : undefined;
      if (element instanceof HTMLButtonElement || tag === 'summary') return 'button';
      if (element instanceof HTMLSelectElement) return element.multiple ? 'listbox' : 'combobox';
      if (element instanceof HTMLTextAreaElement) return 'textbox';
      if (element instanceof HTMLImageElement) return 'img';
      if (element instanceof HTMLInputElement) {
        const type = element.type;
        if (type === 'hidden') return undefined;
        if (['button', 'submit', 'reset', 'image'].includes(type)) return 'button';
        if (type === 'checkbox' || type === 'radio') return type;
        if (type === 'range') return 'slider';
        if (type === 'search') return 'searchbox';
        return 'textbox';
      }
      const editable = element.getAttribute('contenteditable');
      return editable === '' || editable === 'true' ? 'textbox' : undefined;
    };

    /** What the pictures in an element, or the picture it is, are called: all a button that is only a picture says. */
    const pictured = (element: Element): string => {
      const picture = 'img, input[type="image"], svg > title';
      const own = Element.prototype.matches.call(element, picture) ? [element] : [];
      const pictures = [...own, ...Array.from(element.querySelectorAll(picture))];
      return squash(pictures.map((each) => each.getAttribute('alt') ?? each.textContent).join(' '));
    };

    /** The name the page gives an element apart from its content: `aria-label`, or what `aria-labelledby` points at. */
    const ariaName = (element: Element): string => {
      const ids = squash(element.getAttribute('aria-labelledby')).split(' ').filter(Boolean);
      return (
        squash(element.getAttribute('aria-label')) ||
        squash(ids.map((id) => document.getElementById(id)?.textContent).join(' '))
      );
    };

    const nameOf = (element: Element): string => {
      const given = ariaName(element);
      if (given) return given;
      const field =
        element instanceof HTMLInputElement ||
        element instanceof HTMLTextAreaElement ||
        element instanceof HTMLSelectElement;
      if (field) {
        const labels = squash(Array.from(element.labels ?? [], (one) => one.textContent).join(' '));
        if (labels) return labels;
      }
      if (
        element instanceof HTMLInputElement &&
        ['button', 'submit', 'reset'].includes(element.type)
      ) {
        return squash(element.value);
      }
      if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
        if (element.placeholder) return squash(element.placeholder);
      }
      if (element instanceof HTMLImageElement) return squash(element.alt);
      if (element instanceof HTMLSelectElement) return squash(element.getAttribute('title'));
      return (
        squash(element.textContent) || squash(element.getAttribute('title')) || pictured(element)
      );
    };

    const described = (element: Element, role: string, ref: number): string => {
      const name = nameOf(element);
      let line = `- ${role}${name ? ` ${quoted(name)}` : ''} [ref=${ref}]`;
      if (
        element instanceof HTMLInputElement &&
        (element.type === 'checkbox' || element.type === 'radio')
      ) {
        if (element.checked) line += ' [checked]';
      } else if (
        (element instanceof HTMLInputElement && role !== 'button') ||
        element instanceof HTMLTextAreaElement
      ) {
        const secret = element instanceof HTMLInputElement && element.type === 'password';
        if (element.value) line += ` value=${quoted(secret ? '••••' : squash(element.value))}`;
      } else if (element instanceof HTMLSelectElement) {
        const options = Array.from(element.options);
        const chosen = options
          .filter((option) => option.selected)
          .map((option) => squash(option.text));
        const all = options.slice(0, 20).map((option) => squash(option.text));
        line += ` value=${quoted(chosen.join(', '))} options: ${all.map(escaped).join(' | ')}${options.length > 20 ? ' | …' : ''}`;
      }
      const disabled =
        element.hasAttribute('disabled') || element.getAttribute('aria-disabled') === 'true';
      // A link that runs or holds code or text is shown as it is.
      const link =
        element instanceof HTMLAnchorElement
          ? ` → ${element.href.replace(new RegExp(login, 'i'), '$1')}`
          : '';
      return `${unsigned(line)}${link}${disabled ? ' [disabled]' : ''}`;
    };

    /**
     * What holds an element on the page as it is shown: the slot that shows it, else its parent, else the host of its
     * shadow root. A page can name a form's fields like anything the form is read with, so each is read with the
     * element's own getters.
     */
    const holderOf = (element: Element): Element | null => {
      const slot: unknown = Reflect.get(Element.prototype, 'assignedSlot', element);
      if (slot instanceof Element) return slot;
      const parent: unknown = Reflect.get(Node.prototype, 'parentElement', element);
      if (parent instanceof Element) return parent;
      const top = Node.prototype.getRootNode.call(element);
      return top instanceof ShadowRoot ? top.host : null;
    };
    /** An element and all that holds it, the nearest first. */
    const chainOf = (element: Element): Element[] => {
      const holder = holderOf(element);
      return holder ? [element, ...chainOf(holder)] : [element];
    };
    const around = (element: Element, selector: string): Element | null =>
      chainOf(element).find((each) => Element.prototype.matches.call(each, selector)) ?? null;
    const addressOf = (written: string) => {
      try {
        return new URL(written, document.baseURI).href;
      } catch {
        return written;
      }
    };
    const visibleText = (element: Element): string => {
      if (element instanceof HTMLInputElement)
        return ['button', 'submit', 'reset'].includes(element.type)
          ? squash(element.value)
          : pictured(element);
      // What a field holds is in its label already, as is a draft in an editor the page did not name.
      if (element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) return '';
      const editable = element.getAttribute('contenteditable');
      if (
        (editable === '' || editable === 'true') &&
        !element.hasAttribute('aria-label') &&
        !element.hasAttribute('aria-labelledby')
      )
        return '';
      // biome-ignore lint/performance/useDomNodeTextContent: innerText is what a reader sees of it
      const shown: unknown = element instanceof HTMLElement ? element.innerText : undefined;
      return squash(typeof shown === 'string' ? shown : element.textContent) || pictured(element);
    };

    const isSubmitter = (element: Element): element is HTMLButtonElement | HTMLInputElement =>
      (element instanceof HTMLButtonElement && element.type === 'submit') ||
      (element instanceof HTMLInputElement && ['submit', 'image'].includes(element.type));

    /** The address the form of an element is sent to, when it sits in one. */
    const sentTo = (element: Element, click: boolean): string | undefined => {
      // A click on what is inside a button, or on a label, acts on the control.
      const label = around(element, 'label');
      const control =
        around(element, 'button, input') ??
        (label instanceof HTMLLabelElement ? label.control : null) ??
        element;
      const owner =
        control instanceof HTMLButtonElement ||
        control instanceof HTMLInputElement ||
        control instanceof HTMLSelectElement ||
        control instanceof HTMLTextAreaElement
          ? control.form
          : null;
      const form = owner ?? around(control, 'form');
      // Only a control that submits, or a field Enter is pressed in, sends a form: in a text area Enter makes a line.
      const field =
        control instanceof HTMLSelectElement ||
        (control instanceof HTMLInputElement &&
          !['button', 'reset', 'submit', 'image'].includes(control.type));
      if (!isSubmitter(control) && (click || !field)) return undefined;
      if (!(form instanceof HTMLFormElement)) return undefined;
      // Enter in a field presses the form's first submit button, which may send it elsewhere; it is looked for where the
      // form is, a shadow root included.
      const tree = Node.prototype.getRootNode.call(form);
      const buttons = Array.from(
        (tree instanceof ShadowRoot ? tree : document).querySelectorAll('button, input'),
      );
      const presses =
        control instanceof HTMLInputElement && field
          ? buttons.filter(isSubmitter).find((each) => each.form === form)
          : control;
      const written =
        presses?.getAttribute('formaction') ?? Element.prototype.getAttribute.call(form, 'action');
      // A form with no address is sent to the page itself.
      return written ? addressOf(written) : location.href;
    };

    /** The control a label acts on, when what is acted on is the label and not the control: what the click really does. */
    const actsOn = (acted: Element): HTMLElement | undefined => {
      const chain = chainOf(acted);
      const label = around(acted, 'label');
      if (!(label instanceof HTMLLabelElement) || !label.control) return undefined;
      // A click on a link or another control inside the label is that one's own; what a browser would pass on to the
      // label's control, such as an anchor that leads nowhere, is not one.
      const within = chain.slice(0, chain.indexOf(label));
      if (
        chain.includes(label.control) ||
        within.some((each) =>
          each.matches('a[href], button, input:not([type="hidden"]), select, textarea'),
        )
      )
        return undefined;
      return label.control;
    };

    /** The control inside an element that a click on it lands on: what the click really does. */
    const inside = (element: Element, acted: Element): Element | undefined => {
      const chain = chainOf(acted);
      return chain
        .slice(0, Math.max(0, chain.indexOf(element)))
        .find(
          (each) =>
            each.matches(
              'a[href], area[href], button, input:not([type="hidden"]), select, textarea, summary',
            ) || ACTIONABLE.includes(roleOf(each) ?? ''),
        );
    };

    /** A control by what it is and calls itself, never by the label that is pressed for it. */
    const controlName = (control: Element): string => {
      const name =
        ariaName(control) ||
        visibleText(control) ||
        squash(control.getAttribute('title') ?? control.getAttribute('name') ?? control.id);
      return unsigned(`- ${roleOf(control)}${name ? ` ${quoted(name)}` : ''}`);
    };

    /** The link a click follows: the nearest anchor around it that leads somewhere. */
    const linkAround = (element: Element): Element | null =>
      chainOf(element).find((each) => {
        if (!Element.prototype.matches.call(each, 'a, area')) return false;
        const { link } = followed(each);
        return link !== undefined;
      }) ?? null;

    /** Where a link goes: a drawing's, as its animations have taken it, which they may do again at any time. */
    const followed = (anchor: Element | null) => {
      const written =
        anchor?.getAttribute('href') ??
        anchor?.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
      if (!(anchor instanceof SVGElement)) return { link: written ?? undefined, moving: false };
      const href: unknown = Reflect.get(anchor, 'href');
      const now: unknown = typeof href === 'object' && href ? Reflect.get(href, 'animVal') : '';
      const top = anchor.getRootNode();
      const moves = (top instanceof ShadowRoot ? top : document).querySelector(
        '[attributeName="href"], [attributeName$=":href"]',
      );
      return {
        link: typeof now === 'string' && now ? now : (written ?? undefined),
        moving: moves !== null,
      };
    };

    /**
     * Words CSS writes by an element, which its text does not hold: before or after it, or as its marker in a list, the
     * numbers it counts among them; a sign or an icon is no word.
     */
    const writesWords = (element: Element): boolean => {
      const words = (text: string) => /[\p{L}\p{N}]/u.test(text);
      const written = ['::before', '::after', '::marker'].some((side) => {
        const content = getComputedStyle(element, side).content.replace(
          /url\("(?:[^"\\]|\\.)*"\)/g,
          '',
        );
        const quotes = /"(?:[^"\\]|\\.)*"/g;
        return (
          (content.match(quotes) ?? []).some(words) ||
          /\bcounters?\(/.test(content.replace(quotes, ''))
        );
      });
      if (written) return true;
      const { display, listStyleType } = getComputedStyle(element);
      if (!`${display}`.includes('list-item')) return false;
      const marker = `${listStyleType}`;
      return /^["']/.test(marker) ? words(marker) : !MARKS.includes(marker);
    };
    const styledUnread = (element: Element): boolean => {
      const all = [element, ...Array.from(element.querySelectorAll('*'))];
      return all.length > STYLED || all.some(writesWords);
    };

    /**
     * What an element shows and where it leads, apart from its label, which the page words as it likes: each is the
     * page's own data, under a name of its own. `unread` gives why not all of it could be read.
     */
    const seen = (element: Element, acted: Element = element, click = false) => {
      const text = visibleText(element);
      const { link, moving } = followed(linkAround(acted));
      const form = sentTo(acted, click);
      const within = actsOn(acted) ?? inside(element, acted);
      const unread = [
        ...(text.length > SEEN_TEXT ? ['cut'] : []),
        ...(moving ? ['moving'] : []),
        ...(styledUnread(element) || (within ? styledUnread(within) : false) ? ['css'] : []),
        // A button with no words and no name is a picture: what it shows was not read.
        ...(!text &&
        roleOf(element) === 'button' &&
        !(ariaName(element) || squash(element.getAttribute('title')) || pictured(element))
          ? ['textless']
          : []),
      ];
      return {
        fields: {
          ...(text
            ? { text: text.length > SEEN_TEXT ? `${text.slice(0, SEEN_TEXT)}…` : text }
            : {}),
          ...(typeof link === 'string' ? { link: addressOf(link) } : {}),
          ...(form === undefined ? {} : { form }),
          ...(within ? { control: controlName(within) } : {}),
        },
        unread,
      };
    };

    /**
     * A name for an element that only the office's own world holds, so the same one is known again and no two are taken
     * for each other.
     */
    const known = (element: Element): string => {
      const kept: unknown = Reflect.get(globalThis, 'cuboKnown');
      const names = kept instanceof WeakMap ? kept : new WeakMap();
      Reflect.set(globalThis, 'cuboKnown', names);
      const name: unknown = names.get(element) ?? Math.random().toString(36).slice(2);
      names.set(element, name);
      return `${name}`;
    };

    /** The deepest element a click at a point lands on, into the open shadow roots there. */
    const landsOn = (x: number, y: number): Element | null => {
      let found: Element | null = document.elementFromPoint?.(x, y) ?? null;
      const passed = new Set<Element>();
      while (found?.shadowRoot && !passed.has(found)) {
        passed.add(found);
        found = found.shadowRoot.elementFromPoint?.(x, y) ?? found;
      }
      return found;
    };

    /** Whether an element holds another document, or may hold a shadow that is closed: neither can be read. */
    // Read with Element's own getter: a form answers a property's name with its field of that name.
    const tagOf = (element: Element): string =>
      String(Reflect.get(Element.prototype, 'localName', element));
    const framed = (element: Element): boolean => FRAMES.includes(tagOf(element));
    const shadowed = (element: Element): boolean =>
      tagOf(element).includes('-') && !element.shadowRoot;

    /** Focus on an element that cannot have it is focus inside a closed shadow of it. */
    const holdsFocusUnseen = (element: Element): boolean =>
      !element.shadowRoot &&
      SHADOW_HOSTS.includes(element.localName) &&
      !element.hasAttribute('tabindex') &&
      !element.hasAttribute('contenteditable');

    const refOf = (element: Element) => Number(element.getAttribute(REF));
    const marked = () => Array.from(document.querySelectorAll(`[${REF}]`));
    let next = Math.max(0, ...marked().map(refOf)) + 1;
    const mark = (element: Element): number => {
      if (element.hasAttribute(REF)) return refOf(element);
      element.setAttribute(REF, String(next));
      next += 1;
      return next - 1;
    };
    const byRef = (ref: number) => document.querySelector(`[${REF}="${ref}"]`);

    const walk = (node: Node, lines: string[]): void => {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = squash(node.textContent);
        if (text) lines.push(text);
        return;
      }
      if (!(node instanceof Element) || SKIPPED.includes(node.tagName) || hidden(node)) return;
      const role = roleOf(node);
      if (role && ACTIONABLE.includes(role)) {
        lines.push(described(node, role, mark(node)));
        return;
      }
      if (role === 'heading') {
        const written = node.getAttribute('aria-level') ?? '';
        const level = /^\d+$/.test(written)
          ? written
          : /^H[1-6]$/.test(node.tagName)
            ? node.tagName[1]
            : '2';
        lines.push(`- heading ${quoted(nameOf(node))} [level=${level}]`);
        return;
      }
      if (role === 'img') {
        const name = nameOf(node);
        if (name) lines.push(`- img ${quoted(name)}`);
        return;
      }
      for (const child of Array.from(node.shadowRoot?.childNodes ?? [])) walk(child, lines);
      for (const child of Array.from(node.childNodes)) walk(child, lines);
    };

    const pageText = (): string => {
      // biome-ignore lint/performance/useDomNodeTextContent: innerText is the page as a reader sees it, without hidden text
      const text: unknown = root.innerText;
      // An element's textContent is never null; only a browser without innerText, as jsdom, comes here.
      return typeof text === 'string' ? text : `${root.textContent}`;
    };

    /** The element the keys go to, into the open shadow roots around it. */
    const deepFocus = (): Element | null => {
      let element = document.activeElement;
      while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
      return element;
    };

    /**
     * Notes where each press the browser itself makes lands, in the office's own world; a page's scripts can neither
     * see the note nor write it. A pointer press, since a page that takes it may keep the mouse's from following.
     */
    const listen = () => {
      if (Reflect.get(globalThis, 'cuboListens') === true) return;
      Reflect.set(globalThis, 'cuboListens', true);
      addEventListener(
        'pointerdown',
        (event) => {
          if (event.isTrusted) Reflect.set(globalThis, 'cuboPressed', event.composedPath()[0]);
        },
        true,
      );
    };

    const fillable = (element: Element | null): element is HTMLInputElement | HTMLTextAreaElement =>
      element instanceof HTMLTextAreaElement ||
      (element instanceof HTMLInputElement &&
        (FILLED.includes(element.type) || element.type in SET));

    /** Whether text typed where an element has the focus goes into it: a button or a link takes Enter, and no text. */
    const takesText = (element: Element): boolean =>
      element instanceof HTMLTextAreaElement ||
      (element instanceof HTMLInputElement
        ? FILLED.includes(element.type)
        : // A control marked as edited still takes Enter as a control.
          element.matches('[contenteditable]:not([contenteditable="false"])') &&
          !element.matches('button, select, summary, a[href]'));

    /**
     * Sets a date-like field, and reads back what it took: a text it cannot take leaves it as it was, with nothing
     * said to the page.
     */
    const setWhole = (field: HTMLInputElement, wanted: string) => {
      const format = SET[field.type]!;
      const before = field.value;
      field.value = wanted;
      // What the browser writes its own way: a colour's small letters, a date and time's T.
      const written =
        field.type === 'color'
          ? wanted.toLowerCase()
          : field.type === 'datetime-local'
            ? wanted.replace(' ', 'T')
            : wanted;
      const taken = field.value;
      // A range's numbers may be written several ways, and a date and time drops seconds that are zero.
      const plain = (value: string) => {
        if (field.type === 'range') return value.trim() ? `${Number(value)}` : value;
        return field.type === 'datetime-local'
          ? value.replace(/(T\d\d:\d\d):00(?:\.0+)?$/, '$1')
          : value;
      };
      if (plain(taken) !== plain(written)) {
        field.value = before;
        return { outcome: 'format', format: format(field) };
      }
      if (taken !== before) {
        field.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
        field.dispatchEvent(new Event('change', { bubbles: true }));
      }
      const content = contentOf(field);
      return field.value === taken
        ? { outcome: 'done', content }
        : { outcome: 'done', held: false, content };
    };

    /** An element's text with no spaces or unseen marks: an editor shows lines as elements, not as characters. */
    const bare = (text: string) => text.replace(/[\s\u200B\uFEFF]+/g, '');
    /** Whether an element holds what the browser was asked to type: exactly it, or somewhere in it when it was added. */
    const typedIn = (element: Element, { text, clear }: { text: string; clear: boolean }) => {
      const held = bare(
        element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
          ? element.value
          : `${element.textContent}`,
      );
      return clear ? held === bare(text) : held.includes(bare(text));
    };

    /**
     * Puts the selection back in a focused field, wherever the page has left the document's: over all it holds, or with
     * the caret after it. Email and number fields set no caret, so theirs is moved off the end of a whole selection.
     */
    const place = (field: HTMLInputElement | HTMLTextAreaElement, all: boolean) => {
      field.select();
      if (all) return;
      if (field.selectionStart === null) {
        const selection: { modify?: (...how: string[]) => void } | null = document.getSelection();
        selection?.modify?.('move', 'forward', 'character');
      } else field.setSelectionRange(field.value.length, field.value.length);
    };

    /**
     * A field's value without the signs a page adds as it writes it, each only when the text asked for has
     * none of its kind: a currency, brackets, slashes, hyphens inside, decimals that are nothing, and what parts the
     * thousands of a properly grouped number, with one kind of sign. A minus in front, and any other point or comma, stay.
     */
    const figures = (held: string, asked: string): string => {
      const added = (sign: string) => (asked.includes(sign) ? sign : '');
      return held
        .replace(/[\p{Sc}()[\]{}/]/gu, added)
        .replace(/(?<=[\p{L}\p{N}])-(?=[\p{L}\p{N}])/gu, added)
        .replace(/[.,]00?$/, (end) => (asked.includes(end.charAt(0)) ? end : ''))
        .replace(/(?<![\p{N}.,])[1-9]\d{0,2}([.,])\d{3}(?:\1\d{3})*(?!\p{N})/gu, (run, sign) =>
          asked.includes(sign) ? run : run.replaceAll(sign, ''),
        );
    };

    /**
     * Whether a field holds the text asked for. A password or a number field must hold exactly it. Elsewhere a field may
     * reformat: spaces, case and the signs `figures` leaves out may differ, and nothing else.
     */
    const holds = (held: string, wanted: string, exact: boolean): boolean => {
      if (exact) return held === wanted;
      const bare = (text: string) => text.toLowerCase().replace(/\s+/g, '');
      const asked = bare(wanted);
      // Brackets around the whole of a figure may say it is negative, so unasked ones are a difference.
      const inBrackets = /^\P{N}*\([^()\p{N}]*\p{N}[^()]*\)\P{N}*$/u;
      if (!asked.includes('(') && inBrackets.test(bare(held))) return false;
      if (!asked) return !/[\p{L}\p{N}]/u.test(held);
      return figures(bare(held), asked) === asked;
    };

    /**
     * All that makes an element the one a card was made from: which element it is, what was read of it, the form that
     * owns it and, for a drop-down, every option, the unseen ones and their values too.
     */
    const fingerprint = (element: Element, read: object): string => {
      const owner =
        element instanceof HTMLInputElement ||
        element instanceof HTMLTextAreaElement ||
        element instanceof HTMLSelectElement
          ? element.form
          : null;
      const options =
        element instanceof HTMLSelectElement
          ? Array.from(element.options, (option) => [
              option.value,
              option.text,
              option.matches(':disabled'),
              option.closest('optgroup')?.label,
            ])
          : [];
      const kind = element instanceof HTMLInputElement ? element.type : element.localName;
      return JSON.stringify([known(element), kind, owner && known(owner), options, read]);
    };

    /**
     * A name for what a field or an editor holds, the same while it holds the same: it says whether that changed between
     * two looks, and nothing of it leaves the page.
     */
    const contentOf = (element: Element): string => {
      const field =
        element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
          ? element.value
          : `${element.textContent}`;
      const kept: unknown = Reflect.get(globalThis, 'cuboContent');
      const marks = kept instanceof WeakMap ? kept : new WeakMap();
      Reflect.set(globalThis, 'cuboContent', marks);
      const last: unknown = marks.get(element);
      if (typeof last === 'object' && last && Reflect.get(last, 'field') === field)
        return `${Reflect.get(last, 'mark')}`;
      const mark = Math.random().toString(36).slice(2);
      marks.set(element, { field, mark });
      return mark;
    };

    /**
     * Whether a pinch zoomed the page and moved what is seen aside: the pointer is sent to a place on the screen, and
     * elements are read where they are in the page.
     */
    const shifted = (): boolean => {
      const view = window.visualViewport;
      return !!view && (view.offsetLeft !== 0 || view.offsetTop !== 0);
    };

    /** What the element with a number is now, where it is and what an action on it would reach. */
    const point = (
      ref: number,
      how: {
        readonly click?: true;
        readonly act?: true;
        readonly at?: { readonly x: number; readonly y: number };
        readonly typed?: { readonly text: string; readonly clear: boolean };
      },
    ) => {
      const element = byRef(ref);
      if (!element) return { found: false as const };
      // At once, whatever the page says of its scrolling: the place is read as soon as this returns.
      if (!how.at)
        element.scrollIntoView?.({ block: 'center', inline: 'center', behavior: 'instant' });
      const box = element.getBoundingClientRect();
      const role = roleOf(element) ?? element.tagName.toLowerCase();
      const x = how.at?.x ?? Math.round(box.left + box.width / 2);
      const y = how.at?.y ?? Math.round(box.top + box.height / 2);
      // A click goes to what is at that point: a link inside the element, or something lying over it.
      const hit = landsOn(x, y);
      const chain = hit ? chainOf(hit) : [];
      const covered = hit !== null && !chain.includes(element);
      const acted = hit !== null && !covered ? hit : element;
      const blocked = chain.some(framed);
      const between = chain.slice(0, chain.indexOf(element) + 1);
      const { fields, unread } = seen(element, acted, how.click);
      // Nothing at the point is a place outside the window.
      if (hit === null) unread.push('nowhere');
      if (hit !== null && covered) unread.push(`covered:${known(hit)}`);
      if (blocked || [element, ...between].some(framed)) unread.push('frame');
      // A shadow holds what the element's text does not, whether the hit is in one or the element is or holds one.
      if (
        [element, ...between].some(shadowed) ||
        acted.getRootNode() !== element.getRootNode() ||
        [element, ...Array.from(element.querySelectorAll('*'))].some((each) => each.shadowRoot)
      )
        unread.push('shadow');
      const label = described(element, role, ref);
      // Read at a point, under a press: whether that press landed on the element.
      const pressed: unknown = how.at && Reflect.get(globalThis, 'cuboPressed');
      const landed = pressed instanceof Element && chainOf(pressed).includes(element);
      const focused = deepFocus();
      // What has the focus in the element, when that is not the element: text goes there, and Enter with it.
      const holder =
        how.act &&
        focused &&
        focused !== element &&
        chainOf(focused).includes(element) &&
        takesText(focused)
          ? focused
          : undefined;
      const form = holder ? sentTo(holder, false) : undefined;
      // What holds the text is read where the text goes.
      const holding = holder ?? element;
      const read = {
        url: page.url,
        label: fields.control ? `${label} acts on ${fields.control}` : label,
        ...fields,
        ...(form === undefined ? {} : { form }),
        ...(unread.length > 0 ? { unread } : {}),
      };
      return {
        found: true as const,
        ...read,
        ...(how.act
          ? {
              fingerprint: fingerprint(element, read),
              identity: known(element),
              content: contentOf(holding),
              ...(holder ? { holder: known(holder) } : {}),
            }
          : {}),
        ...(how.act && fillable(element) ? { fillable: true } : {}),
        ...(how.act && framed(element) ? { embeds: true } : {}),
        ...(how.typed ? { holds: typedIn(holding, how.typed) } : {}),
        ...(blocked ? { blocked: true } : {}),
        ...(landed ? { landed: true } : {}),
        // Pressed, and not on the element, though nothing lies over it: the press went elsewhere than it was sent.
        ...(pressed instanceof Element && !landed && !covered ? { strayed: true } : {}),
        ...(shifted() ? { shifted: true } : {}),
        ...(focused && chainOf(focused).includes(element) ? { focused: true } : {}),
        x,
        y,
        // Where that point is from the page's scroll origin, read with it; left out in a page not scrolled.
        ...(window.scrollX || window.scrollY
          ? { scrolled: { x: window.scrollX, y: window.scrollY } }
          : {}),
        // A menu hides all but itself from screen readers as it opens, its own button among them: still in sight.
        visible: box.width > 0 && box.height > 0 && !(landed ? unshown : hidden)(element),
      };
    };

    switch (command.do) {
      case 'arm':
        listen();
        Reflect.set(globalThis, 'cuboPressed', undefined);
        return !shifted();
      case 'placed':
        return !shifted();
      case 'snapshot': {
        for (const element of marked()) element.removeAttribute(REF);
        next = 1;
        const lines: string[] = [];
        walk(root, lines);
        return { ...page, text: clip(lines.join('\n'), command.limit) };
      }
      case 'read':
        return {
          ...page,
          text: clip(
            pageText()
              .replace(/\n{3,}/g, '\n\n')
              .trim(),
            command.limit,
          ),
        };
      case 'find': {
        const wanted = command.text.toLowerCase();
        const lines: string[] = [];
        for (const element of Array.from(root.querySelectorAll('*'))) {
          if (lines.length >= command.limit) break;
          if (SKIPPED.includes(element.tagName) || hidden(element)) continue;
          const role = roleOf(element);
          if (role && ACTIONABLE.includes(role)) {
            const value = element instanceof HTMLInputElement ? element.value : '';
            if (`${nameOf(element)} ${value}`.toLowerCase().includes(wanted)) {
              lines.push(described(element, role, mark(element)));
            }
            continue;
          }
          const own = squash(
            Array.from(element.childNodes)
              .filter((child) => child.nodeType === Node.TEXT_NODE)
              .map((child) => child.textContent)
              .join(' '),
          );
          if (own.toLowerCase().includes(wanted)) {
            lines.push(
              `- ${element.tagName.toLowerCase()} ${quoted(clip(own, 200))} [ref=${mark(element)}]`,
            );
          }
        }
        return { ...page, lines };
      }
      case 'point':
        return point(command.ref, command);
      case 'focus': {
        const element = byRef(command.ref);
        if (!(element instanceof HTMLElement)) return { found: false, editable: false };
        const field = element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement;
        const editable = field
          ? takesText(element) && !element.readOnly && !element.disabled
          : roleOf(element) === 'textbox';
        element.focus();
        if (command.clear && field) element.select();
        else if (command.clear && editable) document.getSelection()?.selectAllChildren(element);
        return { found: true, editable };
      }
      // One script reads, compares and acts: the page runs nothing in between.
      case 'fill': {
        const field = byRef(command.ref);
        if (fillable(field)) {
          if (field.readOnly || field.disabled) return { outcome: 'uneditable' };
          field.focus();
        }
        const now = point(command.ref, { act: true });
        if (!fillable(field) || !now.found || !now.visible) return { outcome: 'changed', now };
        // The focus handler may have moved the number: what was read must be what is typed into.
        if (byRef(command.ref) !== field) return { outcome: 'changed', now };
        // The browser's editing command types where the focus is: the page's focus handler may have passed it on.
        if (deepFocus() !== field) return { outcome: 'unfocused' };
        if (now.fingerprint !== command.fingerprint) return { outcome: 'changed', now };
        if (field instanceof HTMLInputElement && field.type in SET)
          return setWhole(field, `${command.clear ? '' : field.value}${command.text}`);
        const wanted = `${command.clear ? '' : field.value}${command.text}`;
        const numeric = field.type === 'number';
        const exact = numeric || field.type === 'password';
        let nothing = false;
        // Nothing to add to what stays: a delete at the caret would take a character away.
        if (command.text || command.clear) {
          place(field, command.clear);
          const before = field.value;
          let heard = false;
          const hear = () => {
            heard = true;
          };
          field.addEventListener('input', hear, true);
          // Into the field as typing would go: within maxlength, with the browser's own input event.
          const taken = command.text
            ? document.execCommand('insertText', false, command.text)
            : document.execCommand('delete');
          field.removeEventListener('input', hear, true);
          // The browser refuses to delete from a field with nothing in it, which is empty all the same. Into a full
          // field it says it typed, though no input follows and nothing changes.
          nothing = command.text
            ? !taken || (!heard && field.value === before)
            : !taken && field.value !== '';
        }
        if (nothing) return { outcome: 'nothing', ...(numeric ? { number: true } : {}) };
        const content = contentOf(field);
        if (holds(field.value, wanted, exact)) return { outcome: 'done', content };
        return { outcome: 'done', held: false, content };
      }
      case 'select': {
        const element = byRef(command.ref);
        const now = point(command.ref, { act: true });
        if (!now.found || !now.visible || now.fingerprint !== command.fingerprint)
          return { outcome: 'changed', now };
        if (!(element instanceof HTMLSelectElement))
          return { outcome: 'done', chosen: [], missing: command.values };
        if (element.matches(':disabled')) return { outcome: 'uneditable' };
        const options = Array.from(element.options);
        // The text shown is what was chosen; a value that is another option's makes the choice read two ways.
        const choices = command.values.map((value) => {
          const shown = options.filter((option) => squash(option.text) === squash(value));
          const named = options.find((option) => option.value === value);
          return {
            value,
            split: named !== undefined && shown.length > 0 && !shown.includes(named),
            option: shown.find((option) => option === named) ?? shown[0] ?? named,
          };
        });
        const split = choices.filter((choice) => choice.split).map((choice) => choice.value);
        if (split.length > 0) return { outcome: 'done', chosen: [], missing: [], split };
        const matched = choices.map((choice) => choice.option);
        const disabled = choices
          .filter((choice) => choice.option?.matches(':disabled'))
          .map((choice) => choice.value);
        if (disabled.length > 0) return { outcome: 'done', chosen: [], missing: [], disabled };
        // A list that takes one keeps the last of those named.
        const taken = matched.filter((option) => option !== undefined);
        const wanted = (element.multiple ? taken : taken.slice(-1)).map((option) =>
          squash(option.text),
        );
        if (!element.multiple && matched.some(Boolean))
          for (const option of options) option.selected = false;
        for (const option of matched) if (option) option.selected = true;
        element.dispatchEvent(new Event('input', { bubbles: true }));
        element.dispatchEvent(new Event('change', { bubbles: true }));
        // The page's handlers have run: the list is read again, the one now in its place if they replaced it.
        const after = element.isConnected ? element : byRef(command.ref);
        const missing = command.values.filter((_, index) => !matched[index]);
        if (!(after instanceof HTMLSelectElement))
          return { outcome: 'done', chosen: [], missing, unconfirmed: true };
        const chosen = Array.from(after.options)
          .filter((option) => option.selected)
          .map((option) => squash(option.text));
        return {
          outcome: 'done',
          chosen,
          missing,
          ...(wanted.every((text) => chosen.includes(text)) ? {} : { undone: true }),
        };
      }
      case 'focused': {
        const element = deepFocus();
        if (!element || element === root || element === document.documentElement)
          return { url: page.url, label: 'the page itself: nothing has focus', page: true };
        // A focused editor's label holds all its text; one cut at the limit was not read whole.
        const labelled = (label: string) => ({
          label: clip(label, command.limit),
          ...(label.length > command.limit ? { unread: ['cut'] } : {}),
        });
        // What has focus inside a frame is not read, so the keys may go anywhere in it.
        const kind = element.localName;
        if (kind === 'iframe' || kind === 'frame') {
          const name = squash(element.getAttribute('title') ?? element.getAttribute('name'));
          return {
            url: page.url,
            identity: known(element),
            frame: true,
            ...labelled(unsigned(`a frame: ${quoted(name)}`)),
            unread: ['frame'],
          };
        }
        const role = roleOf(element) ?? element.tagName.toLowerCase();
        const { fields, unread } = seen(element);
        const read = {
          url: page.url,
          identity: known(element),
          ...labelled(described(element, role, mark(element))),
          ...fields,
          // What is typed in its own document is not typed in it.
          ...(kind === 'object' || kind === 'embed' ? { embedded: true } : {}),
        };
        const why = [
          ...(read.unread ?? []),
          ...unread,
          ...(framed(element) ? ['frame'] : []),
          ...(shadowed(element) || holdsFocusUnseen(element) ? ['shadow'] : []),
        ];
        return why.length > 0 ? { ...read, unread: [...new Set(why)] } : read;
      }
      case 'frame': {
        const element = deepFocus();
        return element && known(element) === command.identity ? element : null;
      }
      case 'focusOn': {
        const element = deepFocus();
        // The page itself, as `focused` tells of it.
        if ('page' in command) {
          if (element && element !== root && element !== document.documentElement) return false;
          return element ?? root;
        }
        if (!element || known(element) !== command.identity) return false;
        if (framed(element)) {
          // A frame's element need not match `:focus` while its own document has the focus.
          if (element.localName === 'iframe' || element.localName === 'frame')
            return command.frame ? element : 'inside';
          // Without the focus, what is in an object or an embed cannot be told from the element itself.
          if (!document.hasFocus()) return 'inside';
        }
        // An element with a closed shadow root stays the focused one while a frame in there has the focus, and matches
        // `:focus` no longer. A page without the focus, as a followed one behind other windows, matches nothing, and a
        // page in design mode takes text with nothing focused in it.
        return element === document.body ||
          element === document.documentElement ||
          !document.hasFocus() ||
          element.matches(':focus')
          ? element
          : 'inside';
      }
      case 'contains':
        return squash(pageText()).toLowerCase().includes(command.text.toLowerCase());
      case 'ready':
        return document.readyState === 'complete';
    }
  };
}
