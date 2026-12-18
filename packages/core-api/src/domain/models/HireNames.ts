import type { Look } from '@cubo/contract/kernel/Look';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Looks } from '@cubo/contract/kernel/Looks';
import { Injectable } from '@nestjs/common';

/**
 * A person's look as their best-known portraits show them:
 *   skin     0 lightest … 4 darkest
 *   style    0 short, 1 long, 2 curly, 3 bun, 4 bob, 5 short with a beard
 *   hair     0 dark brown, 1 black, 2 brown, 3 auburn, 4 blond, 5 grey
 *   outfit   0–7
 * Grey-haired women wear their hair long or in a bun: a grey bob reads as a short cut.
 */
type Portrait = readonly [name: string, skin: number, style: number, hair: number, outfit: number];

const PEOPLE: readonly Portrait[] = [
  ['Ada Lovelace', 0, 3, 0, 6],
  ['Alan Turing', 0, 0, 0, 1],
  ['Grace Hopper', 0, 3, 5, 1],
  ['Edsger Dijkstra', 0, 5, 5, 0],
  ['Margaret Hamilton', 0, 1, 2, 3],
  ['Donald Knuth', 0, 0, 5, 5],
  ['Barbara Liskov', 0, 1, 5, 4],
  ['Dennis Ritchie', 0, 5, 0, 2],
  ['Frances Allen', 0, 1, 5, 0],
  ['Ken Thompson', 0, 5, 5, 2],
  ['Radia Perlman', 0, 2, 0, 7],
  ['Tim Berners-Lee', 0, 0, 2, 4],
  ['Shafi Goldwasser', 1, 2, 1, 6],
  ['Linus Torvalds', 0, 0, 4, 1],
  ['Adele Goldberg', 0, 4, 0, 3],
  ['Niklaus Wirth', 0, 0, 5, 1],
  ['Karen Spärck Jones', 0, 1, 5, 6],
  ['Bjarne Stroustrup', 0, 0, 5, 0],
  ['Jean Sammet', 0, 4, 0, 5],
  ['John McCarthy', 1, 5, 5, 0],
  ['Mary Shaw', 0, 1, 5, 5],
  ['Tony Hoare', 0, 0, 5, 2],
  ['Lynn Conway', 0, 1, 3, 1],
  ['Leslie Lamport', 0, 5, 5, 6],
  ['Katherine Johnson', 3, 4, 1, 4],
  ['Alan Kay', 0, 5, 5, 7],
  ['Sophie Wilson', 0, 1, 4, 2],
  ['Vint Cerf', 0, 5, 5, 5],
  ['Annie Easley', 4, 2, 1, 4],
  ['Claude Shannon', 0, 0, 0, 2],
  ['Betty Holberton', 0, 4, 2, 1],
  ['John Backus', 0, 0, 0, 4],
  ['Kathleen Booth', 0, 4, 0, 6],
  ['Brian Kernighan', 0, 0, 5, 4],
  ['Dorothy Vaughan', 3, 2, 1, 4],
  ['Guido van Rossum', 0, 0, 0, 5],
  ['Joan Clarke', 0, 4, 2, 6],
  ['James Gosling', 0, 5, 5, 4],
  ['Susan Kare', 0, 1, 2, 7],
  ['Anders Hejlsberg', 0, 0, 4, 2],
  ['Elizabeth Feinler', 0, 1, 5, 7],
  ['Kent Beck', 0, 5, 5, 1],
  ['Fei-Fei Li', 1, 1, 1, 6],
  ['Ward Cunningham', 1, 5, 5, 5],
  ['Evelyn Berezin', 0, 4, 1, 3],
  ['Douglas Engelbart', 0, 0, 0, 6],
  ['Ivan Sutherland', 0, 0, 5, 6],
  ['Kristen Nygaard', 0, 5, 5, 3],
  ['Yukihiro Matsumoto', 1, 0, 1, 4],
  ['Fred Brooks', 1, 0, 5, 1],
];

const OUTFITS = 8;

/**
 * The names new hires get, in turn: fifty people who shaped software engineering and computer science. Each name comes
 * with the person's look, so a hire looks like who they are named after.
 */
export const HIRE_NAMES: readonly string[] = PEOPLE.map(([name]) => name);

/** The name and look the next hire gets. */
@Injectable()
export class HireNames {
  constructor(private readonly looks: Looks) {}

  /**
   * The next name from `turn` on (wrapping round) that nobody in `taken` has. Once all fifty are in use the round goes on
   * numbered: "Ada Lovelace 2".
   */
  nextHireName(turn: number, taken: readonly string[]): string {
    const used = new Set(taken.map((name) => name.trim().toLowerCase()));
    const count = HIRE_NAMES.length;
    const start = ((Math.trunc(turn) % count) + count) % count;
    for (let round = 1; ; round += 1) {
      for (let offset = 0; offset < count; offset += 1) {
        const name = HIRE_NAMES[(start + offset) % count]!;
        const candidate = round === 1 ? name : `${name} ${round}`;
        if (!used.has(candidate.toLowerCase())) return candidate;
      }
    }
  }

  /** The turn after a hire named `name` (numbered or not); undefined for a name not on the list. */
  turnAfter(name: string): number | undefined {
    const found = this.find(name);
    return found ? (found.index + 1) % HIRE_NAMES.length : undefined;
  }

  /**
   * The look of the person on the list named `name`, as they are best known; a numbered name ("Ada Lovelace 2") wears the
   * next outfit along per round. Glasses and a headset follow from the look, as they do in the portraits' renderer.
   * Undefined for a name not on the list.
   */
  lookOfName(name: string): Look | undefined {
    const found = this.find(name);
    if (!found) return undefined;
    const [, skin, style, hair, outfit] = PEOPLE[found.index]!;
    const shirt = (outfit + found.round - 1) % OUTFITS;
    return {
      skin,
      hair,
      hairStyle: style,
      shirt,
      accessory: this.accessoryOf(skin, style, hair, shirt),
    };
  }

  /** A new hire's look: their own for a name on the list, else the stable look of their id. */
  lookForHire(name: string, id: string): Look {
    return this.lookOfName(name) ?? this.looks.lookFromSeed(id);
  }

  /** 1 glasses, 2 headset, 0 none: glasses when hair and outfit add to a multiple of 5, a headset by skin and style. */
  private accessoryOf(skin: number, style: number, hair: number, shirt: number): number {
    if ((hair + shirt) % 5 === 0) return 1;
    return (skin + style) % 7 === 3 ? 2 : 0;
  }

  private find(name: string): { readonly index: number; readonly round: number } | undefined {
    const trimmed = name.trim();
    const space = trimmed.lastIndexOf(' ');
    const suffix = Number(trimmed.slice(space + 1));
    const numbered = space > 0 && Number.isInteger(suffix) && suffix > 1;
    const plain = (numbered ? trimmed.slice(0, space) : trimmed).toLowerCase();
    const index = HIRE_NAMES.findIndex((each) => each.toLowerCase() === plain);
    return index < 0 ? undefined : { index, round: numbered ? suffix : 1 };
  }
}
