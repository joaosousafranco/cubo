import type { Picture, Relation } from './models/PptxParts.types';
import type { OfficeXml } from './OfficeXml';

/** The deck's parts, parsed when first asked for, and its pictures, turned into object URLs when first drawn. */
export class PptxPackage {
  private readonly parsed = new Map<string, Element | null>();
  private readonly shown = new Map<string, string | null>();
  readonly urls: string[] = [];

  constructor(
    private readonly xml: OfficeXml,
    private readonly texts: ReadonlyMap<string, string>,
    private readonly pictures: ReadonlyMap<string, Picture>,
  ) {}

  part(name: string | null): Element | null {
    if (name === null) return null;
    let found = this.parsed.get(name);
    if (found === undefined) {
      const source = this.texts.get(name);
      found = source === undefined ? null : this.xml.parse(source);
      this.parsed.set(name, found);
    }
    return found;
  }

  relations(partName: string | null): Map<string, Relation> {
    const map = new Map<string, Relation>();
    if (partName === null) return map;
    const slash = partName.lastIndexOf('/');
    const folder = partName.slice(0, slash + 1);
    for (const r of this.xml.kids(
      this.part(`${folder}_rels/${partName.slice(slash + 1)}.rels`),
      'Relationship',
    )) {
      const id = this.xml.attr(r, 'Id');
      if (id === null || this.xml.attr(r, 'TargetMode') === 'External') continue;
      map.set(id, {
        type: this.xml.text(r, 'Type'),
        target: this.resolve(folder, this.xml.text(r, 'Target')),
      });
    }
    return map;
  }

  related(partName: string | null, type: string): string | null {
    return this.xml.firstOf([...this.relations(partName).values()], (r) =>
      r.type.endsWith(`/${type}`) ? r.target : null,
    );
  }

  /** A picture as an object URL, made once; null when the deck has no such picture. */
  picture(name: string): string | null {
    let url = this.shown.get(name);
    if (url === undefined) {
      const picture = this.pictures.get(name);
      url = picture ? URL.createObjectURL(new Blob([picture.bytes], { type: picture.type })) : null;
      if (url) this.urls.push(url);
      this.shown.set(name, url);
    }
    return url;
  }

  /** A relationship's target as a part name: relative to the folder of the part that points, or from the root. */
  private resolve(folder: string, target: string): string {
    const out: string[] = [];
    for (const segment of (target.startsWith('/') ? target : folder + target).split('/')) {
      if (segment === '..') out.pop();
      else if (segment !== '.' && segment !== '') out.push(segment);
    }
    return out.join('/');
  }
}
