import {
  type ExportFormat,
  type ExportLanguage,
  SLIDE_HEIGHT,
  SLIDE_WIDTH,
} from '@cubo/contract/kernel/Designs';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PageDocument } from '@cubo/contract/kernel/PageDocument';
import { Injectable } from '@nestjs/common';
import type { Design, DesignOption, Slide } from './Design';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { DesignRules } from './DesignRules';

/** A screen of a mock-up a deck points to, carried at the end of the exported deck. */
export type LinkedScreen = {
  readonly anchor: string;
  readonly title: string;
  readonly html: string;
};

/** The words an exported deck says of its own, in the user's language. */
const WORDS: Record<
  ExportLanguage,
  { mockup: string; back: string; previous: string; next: string }
> = {
  en: {
    mockup: 'Mock-up',
    back: 'Back to the slides',
    previous: 'Previous slide',
    next: 'Next slide',
  },
  pt: {
    mockup: 'Maqueta',
    back: 'Voltar aos diapositivos',
    previous: 'Diapositivo anterior',
    next: 'Diapositivo seguinte',
  },
};

/** How a file of each format is named and typed. */
export const EXPORT_TYPES: Record<
  ExportFormat,
  { readonly extension: string; readonly mimeType: string }
> = {
  pptx: {
    extension: 'pptx',
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  },
  pdf: { extension: 'pdf', mimeType: 'application/pdf' },
  html: { extension: 'html', mimeType: 'text/html' },
};
/**
 * Printed, a page keeps its colours and backgrounds as it shows on screen. A page in a frame prints no background it
 * gives its body alone, so that one is given to the page's root as well.
 */
const PRINT_COLOURS =
  '<style>*{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}</style>' +
  '<script>(function(){function lift(){var r=document.documentElement,b=document.body;if(!b)return;' +
  "var rs=getComputedStyle(r);if(rs.backgroundColor==='rgba(0, 0, 0, 0)'&&rs.backgroundImage==='none'){" +
  'var bs=getComputedStyle(b);r.style.backgroundColor=bs.backgroundColor;r.style.backgroundImage=bs.backgroundImage;}}' +
  "lift();addEventListener('load',lift);})();</script>";
const STYLE = `
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
html,body{margin:0;height:100%;background:#16181d;font:14px/1.4 system-ui,sans-serif;color:#fff}
.page{position:absolute;inset:0 0 56px;display:none;align-items:center;justify-content:center;overflow:hidden}
.page.shown{display:flex}
.stage{position:relative;flex:none;width:${SLIDE_WIDTH}px;height:${SLIDE_HEIGHT}px;transform-origin:center}
.stage iframe{display:block;width:100%;height:100%;border:0;background:#fff}
.link{position:absolute;right:16px;bottom:16px;padding:6px 12px;border-radius:999px;background:rgba(17,17,17,.85);color:#fff;text-decoration:none;font-size:13px}
.link:focus-visible,.controls button:focus-visible{outline:2px solid #8ab4ff;outline-offset:2px}
.notes{display:none}
.controls{position:fixed;left:0;right:0;bottom:0;height:56px;display:flex;align-items:center;justify-content:center;gap:16px}
.controls button{width:36px;height:36px;border:1px solid #3a3f4a;border-radius:8px;background:#22252c;color:#fff;font-size:18px;cursor:pointer}
.controls output{min-width:72px;text-align:center;font-variant-numeric:tabular-nums}
@media print{
@page{size:${SLIDE_WIDTH}px ${SLIDE_HEIGHT}px;margin:0}
html,body{height:auto;background:#fff}
.page{position:relative;inset:auto;display:block;width:${SLIDE_WIDTH}px;height:${SLIDE_HEIGHT}px;break-after:page}
.stage{transform:none!important}
.controls,.back{display:none}
}`;

const SCRIPT = `
(function(){
var slides=[].slice.call(document.querySelectorAll('.slide'));
var pages=[].slice.call(document.querySelectorAll('.page'));
var count=document.querySelector('output');
var at=0;var shown=null;
function fit(){var s=Math.min(innerWidth/${SLIDE_WIDTH},(innerHeight-56)/${SLIDE_HEIGHT});
pages.forEach(function(p){p.firstElementChild.style.transform='scale('+s+')';});}
function show(page){if(!page)return;if(shown)shown.classList.remove('shown');shown=page;page.classList.add('shown');
var i=slides.indexOf(page);if(i>=0)at=i;count.textContent=(at+1)+' / '+slides.length;
if(location.hash!=='#'+page.id)history.replaceState(null,'','#'+page.id);}
function go(step){show(slides[Math.max(0,Math.min(slides.length-1,at+step))]);}
function fromHash(){show(document.getElementById(location.hash.slice(1))||slides[at]);}
document.getElementById('previous').onclick=function(){go(-1);};
document.getElementById('next').onclick=function(){go(1);};
addEventListener('keydown',function(e){
if(['ArrowRight','ArrowDown','PageDown',' '].indexOf(e.key)>=0){e.preventDefault();go(shown&&shown.classList.contains('slide')?1:0);}
else if(['ArrowLeft','ArrowUp','PageUp','Escape'].indexOf(e.key)>=0){e.preventDefault();go(shown&&shown.classList.contains('slide')?-1:0);}
else if(e.key==='Home'){go(-slides.length);}else if(e.key==='End'){go(slides.length);}});
document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a[href^="#"]');
if(a){e.preventDefault();show(document.getElementById(a.getAttribute('href').slice(1)));}});
addEventListener('hashchange',fromHash);addEventListener('resize',fit);fit();fromHash();
})();`;

/** Writes a design's slides as one HTML document that plays them, and names the file it goes in. */
@Injectable()
export class DeckExport {
  constructor(
    private readonly designRules: DesignRules,
    private readonly pageDocument: PageDocument,
  ) {}

  /** The file name a deck exports to: its title in plain letters, or "deck". */
  exportFileName(deck: Pick<Design, 'title'>, format: ExportFormat): string {
    const name = deck.title
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80);
    return `${name || 'deck'}.${EXPORT_TYPES[format].extension}`;
  }

  private escapeHtml(text: string) {
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  private anchorOf(design: Design, option: DesignOption, screenId: string) {
    return `mockup-${design.id}-${option.id}-${screenId}`;
  }

  /** The option a slide's link shows: the one it names, else the one the user picked, else the first. */
  private linkedOption(design: Design, optionId: string | undefined): DesignOption | undefined {
    return (
      design.options.find((option) => option.id === optionId) ??
      design.options.find((option) => option.id === design.vote?.optionId) ??
      design.options[0]
    );
  }

  /** Where a slide's link goes in the exported deck, and what it says; none when its mock-up is gone. */
  private slideLink(
    slide: Slide,
    mockups: readonly Design[],
  ): { anchor: string; label: string } | undefined {
    const link = slide.mockup;
    const design = mockups.find((each) => each.id === link?.designId);
    const option = design && this.linkedOption(design, link?.optionId);
    const screen =
      option && (option.screens.find((each) => each.id === link?.screenId) ?? option.screens[0]);
    if (!design || !option || !screen) return undefined;
    const letter = this.designRules.optionLetter(design.options.indexOf(option));
    return {
      anchor: this.anchorOf(design, option, screen.id),
      label: `${design.title} · ${letter} · ${screen.title}`,
    };
  }

  /** Every screen of the options the deck's slides point to, once each, in the order they are first pointed to. */
  linkedScreens(deck: Design, mockups: readonly Design[]): LinkedScreen[] {
    const screens = new Map<string, LinkedScreen>();
    for (const slide of deck.slides) {
      const design = mockups.find((each) => each.id === slide.mockup?.designId);
      const option = design && this.linkedOption(design, slide.mockup?.optionId);
      if (!design || !option) continue;
      const letter = this.designRules.optionLetter(design.options.indexOf(option));
      for (const screen of option.screens) {
        const anchor = this.anchorOf(design, option, screen.id);
        screens.set(anchor, {
          anchor,
          title: `${design.title} · ${letter} · ${screen.title}`,
          html: screen.html,
        });
      }
    }
    return [...screens.values()];
  }

  private frame(title: string, html: string) {
    return `<iframe title="${this.escapeHtml(title)}" sandbox="allow-scripts" srcdoc="${this.escapeHtml(`${this.pageDocument.of(html)}${PRINT_COLOURS}`)}"></iframe>`;
  }

  /**
   * A deck as one web page that carries everything it needs: it plays a slide at a time, scaled to the window, with the
   * keys and buttons; its slides' links open the mock-up screens it carries at its end. Printed, it is a page per slide.
   */
  deckDocument(deck: Design, mockups: readonly Design[], language: ExportLanguage): string {
    const words = WORDS[language];
    const firstLinking = new Map<string, string>();
    const slides = deck.slides.map((slide) => {
      const link = this.slideLink(slide, mockups);
      if (link && !firstLinking.has(link.anchor)) firstLinking.set(link.anchor, slide.id);
      const linked = link
        ? `<a class="link" href="#${link.anchor}">${this.escapeHtml(`${words.mockup}: ${link.label}`)}</a>`
        : '';
      const notes = slide.notes
        ? `<aside class="notes">${this.escapeHtml(slide.notes)}</aside>`
        : '';
      return `<section class="page slide" id="${slide.id}" aria-label="${this.escapeHtml(slide.title)}"><div class="stage">${this.frame(slide.title, slide.html)}${linked}</div>${notes}</section>`;
    });
    const screens = this.linkedScreens(deck, mockups).map((screen) => {
      const back = firstLinking.get(screen.anchor) ?? deck.slides[0]?.id;
      return `<section class="page mockup" id="${screen.anchor}" aria-label="${this.escapeHtml(screen.title)}"><div class="stage">${this.frame(screen.title, screen.html)}<a class="link back" href="#${back}">${this.escapeHtml(words.back)}</a></div></section>`;
    });
    return [
      '<!doctype html>',
      `<html lang="${language === 'pt' ? 'pt-PT' : 'en'}">`,
      '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
      `<title>${this.escapeHtml(deck.title)}</title><style>${STYLE}</style></head>`,
      `<body><main>${[...slides, ...screens].join('')}</main>`,
      `<nav class="controls"><button id="previous" type="button" aria-label="${this.escapeHtml(words.previous)}">‹</button>`,
      `<output aria-live="polite"></output><button id="next" type="button" aria-label="${this.escapeHtml(words.next)}">›</button></nav>`,
      `<script>${SCRIPT}</script></body></html>`,
    ].join('\n');
  }
}
