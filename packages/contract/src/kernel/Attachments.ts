/** An image or any other file sent with a message, its content in base64. */
export type Attachment = {
  readonly name: string;
  readonly mediaType: string;
  readonly data: string;
};

export type AttachmentKind = 'image' | 'file';

/** What the transcript keeps of an attachment: never its content. */
export type AttachmentInfo = { readonly name: string; readonly kind: AttachmentKind };

export const MAX_ATTACHMENTS = 20;
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
export const MAX_ATTACHMENTS_BYTES = 50 * 1024 * 1024;

/** How the line naming a message's attachments starts; the office shows the attachments instead. */
export const LEGEND_START = '[Attached to this message, in order:';

const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp'];

const IMAGE_TYPES: Readonly<Record<string, string>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
};

export type AttachmentProblem =
  | { readonly kind: 'tooMany'; readonly max: number }
  | { readonly kind: 'empty' }
  | { readonly kind: 'tooLarge'; readonly name: string; readonly maxMb: number }
  | { readonly kind: 'tooLargeTogether'; readonly maxMb: number };

const MB = 1024 * 1024;

/** What the office knows of a message's attachments: their kinds, labels, limits and the legend the agent reads. */
export class Attachments {
  /** An image travels with the message as itself; any other file is put in the task's folder for the agent to read. */
  attachmentKind(attachment: Pick<Attachment, 'name' | 'mediaType'>): AttachmentKind {
    const name = attachment.name.toLowerCase();
    return attachment.mediaType.toLowerCase().startsWith('image/') ||
      IMAGE_EXTENSIONS.some((ext) => name.endsWith(ext))
      ? 'image'
      : 'file';
  }

  /** An image's media type, from its name when the browser gave none. */
  imageMediaType(attachment: Pick<Attachment, 'name' | 'mediaType'>): string {
    if (attachment.mediaType) return attachment.mediaType;
    const name = attachment.name.toLowerCase();
    return IMAGE_TYPES[name.slice(name.lastIndexOf('.') + 1)] ?? 'image/png';
  }

  attachmentInfo(attachment: Pick<Attachment, 'name' | 'mediaType'>): AttachmentInfo {
    return { name: attachment.name, kind: this.attachmentKind(attachment) };
  }

  /** The size of the content, from the length of its base64. */
  decodedBytes(base64: string): number {
    const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
    return Math.floor(base64.length / 4) * 3 - padding;
  }

  /** What is wrong with a message's attachments, if anything: the limits are told before anything runs. */
  attachmentProblem(attachments: readonly Attachment[]): AttachmentProblem | undefined {
    if (attachments.length > MAX_ATTACHMENTS) return { kind: 'tooMany', max: MAX_ATTACHMENTS };
    if (attachments.some((each) => !each.name.trim() || !each.data)) return { kind: 'empty' };
    const tooLarge = attachments.find(
      (each) => this.decodedBytes(each.data) > MAX_ATTACHMENT_BYTES,
    );
    if (tooLarge)
      return { kind: 'tooLarge', name: tooLarge.name, maxMb: MAX_ATTACHMENT_BYTES / MB };
    const total = attachments.reduce((sum, each) => sum + this.decodedBytes(each.data), 0);
    if (total > MAX_ATTACHMENTS_BYTES)
      return { kind: 'tooLargeTogether', maxMb: MAX_ATTACHMENTS_BYTES / MB };
    return undefined;
  }

  /** In English, for the agent and the server's failures. */
  describeAttachmentProblem(problem: AttachmentProblem): string {
    switch (problem.kind) {
      case 'tooMany':
        return `A message can have at most ${problem.max} attachments.`;
      case 'empty':
        return 'An attachment has no name or no content.';
      case 'tooLarge':
        return `'${problem.name}' is larger than ${problem.maxMb} MB.`;
      case 'tooLargeTogether':
        return `A message's attachments can be at most ${problem.maxMb} MB together.`;
    }
  }

  /** Each attachment's label, in order: images and other files are numbered apart ("image 1", "file 1", "image 2"). */
  attachmentLabels(attachments: readonly Pick<Attachment, 'name' | 'mediaType'>[]): string[] {
    let images = 0;
    let files = 0;
    return attachments.map((each) =>
      this.attachmentKind(each) === 'image' ? `image ${++images}` : `file ${++files}`,
    );
  }

  /**
   * The text the agent reads: the user's, then one line naming each attachment by its label, so "{image 1}" in the text means
   * the first image. `where` adds where a file was put. The text alone when there are none. Attachments `before` go ahead of
   * these in the same prompt: the line's labels are numbered after theirs. The text is taken as it is: see `numberedAfter`.
   */
  composeWithLegend(
    text: string,
    attachments: readonly Pick<Attachment, 'name' | 'mediaType'>[],
    where: (index: number) => string | undefined = () => undefined,
    before: readonly Pick<Attachment, 'name' | 'mediaType'>[] = [],
  ): string {
    if (attachments.length === 0) return text;
    const labels = this.attachmentLabels([...before, ...attachments]).slice(before.length);
    const items = attachments.map((each, index) => {
      const place = where(index);
      return `{${labels[index]}} ${each.name}${place ? ` (at ${place})` : ''}`;
    });
    return `${text}\n\n${LEGEND_START} ${items.join('; ')}.]`;
  }

  /**
   * A message's own labels moved past those of the attachments `before`; a label it has no attachment for stays. For what
   * the person wrote with `attachments`, never for what goes ahead of it in a prompt.
   */
  numberedAfter(
    text: string,
    attachments: readonly Pick<Attachment, 'name' | 'mediaType'>[],
    before: readonly Pick<Attachment, 'name' | 'mediaType'>[],
  ): string {
    const count = (of: typeof attachments, kind: string) =>
      of.filter((each) => this.attachmentKind(each) === kind).length;
    return text.replace(/\{(image|file) (\d+)\}/g, (label, kind: string, digits: string) =>
      Number(digits) <= count(attachments, kind)
        ? `{${kind} ${Number(digits) + count(before, kind)}}`
        : label,
    );
  }

  /**
   * The text once the attachment at `index` is removed: its label goes, and the later labels of its kind move down by one, so
   * the text still matches the attachments.
   */
  withoutAttachment(
    text: string,
    attachments: readonly Pick<Attachment, 'name' | 'mediaType'>[],
    index: number,
  ): string {
    const removed = attachments[index];
    if (!removed) return text;
    const kind = this.attachmentKind(removed);
    const number = attachments
      .slice(0, index + 1)
      .filter((each) => this.attachmentKind(each) === kind).length;
    return text
      .split(`{${kind} ${number}}`)
      .join('')
      .replace(new RegExp(`\\{${kind} (\\d+)\\}`, 'g'), (label, digits: string) =>
        Number(digits) > number ? `{${kind} ${Number(digits) - 1}}` : label,
      );
  }
}
