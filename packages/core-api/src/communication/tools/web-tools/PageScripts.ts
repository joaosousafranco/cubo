/// <reference lib="dom" />
import { Injectable } from '@nestjs/common';

/** What the web tools ask a page to do; `onPage` does it inside the page. */
export type PageCommand =
  | { readonly do: 'snapshot'; readonly limit: number }
  | { readonly do: 'read'; readonly limit: number }
  | { readonly do: 'find'; readonly text: string; readonly limit: number }
  | { readonly do: 'point'; readonly ref: number }
  | { readonly do: 'focus'; readonly ref: number; readonly clear: boolean }
  | { readonly do: 'select'; readonly ref: number; readonly values: readonly string[] }
  | { readonly do: 'contains'; readonly text: string }
  | { readonly do: 'focused'; readonly limit: number }
  | { readonly do: 'ready' };

/** The scripts the web tools send the floor browser's pages. */
@Injectable()
export class PageScripts {
  /** The script that runs a command on a page: `onPage`'s own source, called with the command. */
  script(command: PageCommand): string {
    return `(${this.onPage.toString()})(${JSON.stringify(command)})`;
  }

  /**
   * Runs inside the floor browser's page, so it is sent as its own source text: it must use nothing from outside itself,
   * no imports and no helpers of this module. Elements the agent may act on are marked with a number, `[ref=N]`, kept
   * on the element itself so a later command finds it again.
   */
  readonly onPage = (command: PageCommand): unknown => {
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
    /** The plain elements a page can give a shadow of their own; none of them takes focus by itself. */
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
    const root = document.body ?? document.documentElement;
    const squash = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();
    const clip = (text: string, limit: number) =>
      text.length > limit ? `${text.slice(0, limit)}\n[… cut at ${limit} characters]` : text;
    // A page's words go inside quotes on the card: none of their own may end them.
    const escaped = (text: string) => text.replace(/["\\]/g, '\\$&');
    const quoted = (text: string) => `"${escaped(text)}"`;
    const page = { title: document.title, url: location.href };

    const hidden = (element: Element): boolean => {
      if (element.hasAttribute('hidden') || element.getAttribute('aria-hidden') === 'true')
        return true;
      const style = getComputedStyle(element);
      return style.display === 'none' || style.visibility === 'hidden';
    };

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

    const nameOf = (element: Element): string => {
      const label = squash(element.getAttribute('aria-label'));
      if (label) return label;
      const ids = squash(element.getAttribute('aria-labelledby')).split(' ').filter(Boolean);
      const labelledBy = squash(
        ids.map((id) => document.getElementById(id)?.textContent).join(' '),
      );
      if (labelledBy) return labelledBy;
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
      } else if (element instanceof HTMLAnchorElement) {
        line += ` → ${element.href}`;
      }
      if (element.hasAttribute('disabled') || element.getAttribute('aria-disabled') === 'true')
        line += ' [disabled]';
      return line;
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
    const sentTo = (element: Element): string | undefined => {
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
      // Only a control that submits, or a field Enter is pressed in, sends a form.
      const field =
        control instanceof HTMLTextAreaElement ||
        control instanceof HTMLSelectElement ||
        (control instanceof HTMLInputElement &&
          !['button', 'reset', 'submit', 'image'].includes(control.type));
      if (!isSubmitter(control) && !field) return undefined;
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

    /** A control by what it is and calls itself, never by the label that is pressed for it. */
    const controlName = (control: HTMLElement): string => {
      const ids = squash(control.getAttribute('aria-labelledby')).split(' ').filter(Boolean);
      const name =
        squash(control.getAttribute('aria-label')) ||
        squash(ids.map((id) => document.getElementById(id)?.textContent).join(' ')) ||
        visibleText(control) ||
        squash(control.getAttribute('title') ?? control.getAttribute('name') ?? control.id);
      return `- ${roleOf(control)}${name ? ` ${quoted(name)}` : ''}`;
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

    /** Words CSS writes before or after an element, which its text does not hold; a sign or an icon is no word. */
    const writesWords = (element: Element): boolean =>
      ['::before', '::after'].some((side) => {
        const content = getComputedStyle(element, side).content.replace(
          /url\("(?:[^"\\]|\\.)*"\)/g,
          '',
        );
        return (content.match(/"(?:[^"\\]|\\.)*"/g) ?? []).some((each) =>
          /[\p{L}\p{N}]/u.test(each),
        );
      });
    const styledUnread = (element: Element): boolean => {
      const all = [element, ...Array.from(element.querySelectorAll('*'))];
      return all.length > STYLED || all.some(writesWords);
    };

    /**
     * What an element shows and where it leads, apart from its label, which the page words as it likes: each is the
     * page's own data, under a name of its own. `unread` says that not all of it could be read.
     */
    const seen = (element: Element, acted: Element = element) => {
      const text = visibleText(element);
      const { link, moving } = followed(linkAround(acted));
      const form = sentTo(acted);
      const control = actsOn(acted);
      const cut = text.length > SEEN_TEXT;
      return {
        fields: {
          ...(text ? { text: cut ? `${text.slice(0, SEEN_TEXT)}…` : text } : {}),
          ...(typeof link === 'string' ? { link: addressOf(link) } : {}),
          ...(form === undefined ? {} : { form }),
          ...(control ? { control: controlName(control) } : {}),
        },
        unread: cut || moving || styledUnread(element) || (control ? styledUnread(control) : false),
      };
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

    /** Whether an element holds what cannot be read: another document, or a shadow that may be closed. */
    const opaque = (element: Element): boolean =>
      ['iframe', 'frame', 'object', 'embed'].includes(element.localName) ||
      (element.localName.includes('-') && !element.shadowRoot);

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

    switch (command.do) {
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
      case 'point': {
        const element = byRef(command.ref);
        if (!element) return { found: false };
        // At once, whatever the page says of its scrolling: the place is read as soon as this returns.
        element.scrollIntoView?.({ block: 'center', inline: 'center', behavior: 'instant' });
        const box = element.getBoundingClientRect();
        const role = roleOf(element) ?? element.tagName.toLowerCase();
        const x = Math.round(box.left + box.width / 2);
        const y = Math.round(box.top + box.height / 2);
        // A click goes to what is at that point: a link inside the element, or something lying over it.
        const hit = landsOn(x, y);
        const chain = hit ? chainOf(hit) : [];
        const covered = hit !== null && !chain.includes(element);
        const acted = hit !== null && !covered ? hit : element;
        // Not all was read where nothing is at the point, as for a place outside the window, or where anything between the hit and the element may hide what it does, or where the hit is in a
        // shadow, or the element is or holds one, whose text the element's does not hold.
        const { fields, unread: cut } = seen(element, acted);
        const unread =
          cut ||
          hit === null ||
          covered ||
          opaque(element) ||
          chain.slice(0, chain.indexOf(element) + 1).some(opaque) ||
          acted.getRootNode() !== element.getRootNode() ||
          [element, ...Array.from(element.querySelectorAll('*'))].some((each) => each.shadowRoot);
        const label = described(element, role, command.ref);
        const focused = deepFocus();
        return {
          found: true,
          url: page.url,
          label: fields.control ? `${label} acts on ${fields.control}` : label,
          ...fields,
          ...(unread ? { unread: true } : {}),
          ...(focused && chainOf(focused).includes(element) ? { focused: true } : {}),
          x,
          y,
          visible: box.width > 0 && box.height > 0 && !hidden(element),
        };
      }
      case 'focus': {
        const element = byRef(command.ref);
        if (!(element instanceof HTMLElement)) return { found: false, editable: false };
        const field = element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement;
        const editable = field
          ? !element.readOnly && !element.disabled
          : roleOf(element) === 'textbox';
        element.focus();
        if (command.clear && field) element.select();
        else if (command.clear && editable) document.getSelection()?.selectAllChildren(element);
        return { found: true, editable };
      }
      case 'select': {
        const element = byRef(command.ref);
        if (!element) return { found: false, chosen: [], missing: command.values };
        if (!(element instanceof HTMLSelectElement))
          return { found: true, chosen: [], missing: command.values };
        const options = Array.from(element.options);
        const matched = command.values.map((value) =>
          options.find((option) => option.value === value || squash(option.text) === squash(value)),
        );
        if (!element.multiple && matched.some(Boolean))
          for (const option of options) option.selected = false;
        for (const option of matched) if (option) option.selected = true;
        element.dispatchEvent(new Event('input', { bubbles: true }));
        element.dispatchEvent(new Event('change', { bubbles: true }));
        return {
          found: true,
          chosen: options.filter((option) => option.selected).map((option) => squash(option.text)),
          missing: command.values.filter((_, index) => !matched[index]),
        };
      }
      case 'focused': {
        const element = deepFocus();
        if (!element || element === root || element === document.documentElement)
          return { url: page.url, label: 'the page itself: nothing has focus' };
        // A focused editor's label holds all its text; one cut at the limit was not read whole.
        const labelled = (label: string) => ({
          label: clip(label, command.limit),
          ...(label.length > command.limit ? { unread: true } : {}),
        });
        // What has focus inside a frame is not read, so the keys may go anywhere in it.
        const kind = element.localName;
        if (kind === 'iframe' || kind === 'frame') {
          const name = squash(element.getAttribute('title') ?? element.getAttribute('name'));
          const source = element.getAttribute('src');
          return {
            url: page.url,
            ...labelled(`a frame: ${quoted(name)} ${source === null ? '' : addressOf(source)}`),
            unread: true,
          };
        }
        const role = roleOf(element) ?? element.tagName.toLowerCase();
        const { fields, unread } = seen(element);
        const read = {
          url: page.url,
          ...labelled(described(element, role, mark(element))),
          ...fields,
        };
        return unread || opaque(element) || holdsFocusUnseen(element)
          ? { ...read, unread: true }
          : read;
      }
      case 'contains':
        return squash(pageText()).toLowerCase().includes(command.text.toLowerCase());
      case 'ready':
        return document.readyState === 'complete';
    }
  };
}
