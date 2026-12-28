import { type Attachment, Attachments, MAX_ATTACHMENT_BYTES } from './Attachments';

const image = (name = 'shot.png'): Attachment => ({ name, mediaType: 'image/png', data: 'aGk=' });
const file = (name = 'notes.txt'): Attachment => ({ name, mediaType: 'text/plain', data: 'aGk=' });
const base64Of = (bytes: number) => 'A'.repeat(Math.ceil(bytes / 3) * 4);

describe('Attachments', () => {
  const attachments = new Attachments();
  describe('attachmentKind', () => {
    it.each([
      [{ name: 'a.bin', mediaType: 'image/svg+xml' }, 'image'],
      [{ name: 'Photo.JPG', mediaType: '' }, 'image'],
      [{ name: 'data.csv', mediaType: 'text/csv' }, 'file'],
    ] as const)('tells an image from another file: %j', (attachment, kind) => {
      // Act
      const result = attachments.attachmentKind(attachment);

      // Assert
      expect(result).toBe(kind);
    });
  });

  describe('imageMediaType', () => {
    it.each([
      [{ name: 'a.png', mediaType: 'image/webp' }, 'image/webp'],
      [{ name: 'Photo.JPG', mediaType: '' }, 'image/jpeg'],
      [{ name: 'noext', mediaType: '' }, 'image/png'],
    ])('knows the media type of an image: %j', (attachment, type) => {
      // Act
      const result = attachments.imageMediaType(attachment);

      // Assert
      expect(result).toBe(type);
    });
  });

  describe('attachmentInfo', () => {
    it('keeps only the name and kind for the transcript', () => {
      // Act
      const info = attachments.attachmentInfo(image());

      // Assert
      expect(info).toEqual({ name: 'shot.png', kind: 'image' });
    });
  });

  describe('decodedBytes', () => {
    it.each([
      ['aGk=', 2],
      ['aA==', 1],
      ['aGVs', 3],
    ])('measures %s as %i bytes', (base64, bytes) => {
      // Act
      const result = attachments.decodedBytes(base64);

      // Assert
      expect(result).toBe(bytes);
    });
  });

  describe('attachmentProblem and describeAttachmentProblem', () => {
    it.each([
      [
        'too many',
        Array.from({ length: 21 }, () => file()),
        'A message can have at most 20 attachments.',
      ],
      [
        'an empty one',
        [{ name: ' ', mediaType: 'text/plain', data: 'aGk=' }],
        'An attachment has no name or no content.',
      ],
      [
        'one without content',
        [{ name: 'a.txt', mediaType: 'text/plain', data: '' }],
        'An attachment has no name or no content.',
      ],
      [
        'one too large',
        [{ ...file('big.zip'), data: base64Of(MAX_ATTACHMENT_BYTES + 3) }],
        "'big.zip' is larger than 25 MB.",
      ],
      [
        'too much together',
        [1, 2, 3].map((n) => ({ ...file(`part${n}.zip`), data: base64Of(20 * 1024 * 1024) })),
        "A message's attachments can be at most 50 MB together.",
      ],
    ])('refuses %s', (_case, sent, message) => {
      // Act
      const problem = attachments.attachmentProblem(sent);

      // Assert
      expect(problem && attachments.describeAttachmentProblem(problem)).toBe(message);
    });

    it('accepts attachments within the limits', () => {
      // Act
      const problem = attachments.attachmentProblem([image(), file()]);

      // Assert
      expect(problem).toBeUndefined();
    });
  });

  describe('attachmentLabels', () => {
    it('numbers images and other files apart', () => {
      // Act
      const labels = attachments.attachmentLabels([image(), file(), image('b.png')]);

      // Assert
      expect(labels).toEqual(['image 1', 'file 1', 'image 2']);
    });
  });

  describe('numberedAfter', () => {
    it('moves a message’s labels past those of the attachments before, and leaves a label it has nothing for', () => {
      // Act
      const text = attachments.numberedAfter(
        'Compare {image 1} with {file 1}, not {file 2}',
        [image(), file()],
        [image('old.png'), file()],
      );

      // Assert
      expect(text).toBe('Compare {image 2} with {file 2}, not {file 2}');
    });
  });

  describe('composeWithLegend', () => {
    it('adds one line naming each attachment by its label, with where a file was put', () => {
      // Act
      const text = attachments.composeWithLegend(
        'Compare {image 1} with {file 1}',
        [image(), file()],
        (index) => (index === 1 ? '.cubo/attachments/notes.txt' : undefined),
      );

      // Assert
      expect(text).toBe(
        'Compare {image 1} with {file 1}\n\n[Attached to this message, in order: {image 1} shot.png; {file 1} notes.txt (at .cubo/attachments/notes.txt).]',
      );
    });

    it('names attachments without saying where, when nobody put them anywhere', () => {
      // Act
      const text = attachments.composeWithLegend('See', [image()]);

      // Assert
      expect(text).toBe('See\n\n[Attached to this message, in order: {image 1} shot.png.]');
    });

    it('numbers its labels after the attachments that go before it, and leaves the text as it is', () => {
      // Act
      const text = attachments.composeWithLegend('RULE {file 1}', [image(), file()], undefined, [
        image('old.png'),
        file(),
      ]);

      // Assert
      expect(text).toBe(
        'RULE {file 1}\n\n[Attached to this message, in order: {image 2} shot.png; {file 2} notes.txt.]',
      );
    });

    it('leaves a message without attachments as it is', () => {
      // Act
      const text = attachments.composeWithLegend('Just text', []);

      // Assert
      expect(text).toBe('Just text');
    });
  });

  describe('withoutAttachment', () => {
    it('drops the label of a removed attachment and moves the later ones of its kind down', () => {
      // Arrange
      const sent = [image('a.png'), file(), image('b.png'), image('c.png')];

      // Act
      const text = attachments.withoutAttachment(
        '{image 1} {file 1} {image 2} then {image 3}',
        sent,
        2,
      );

      // Assert
      expect(text).toBe('{image 1} {file 1}  then {image 2}');
    });

    it('leaves the text alone for an attachment that is not there', () => {
      // Act
      const text = attachments.withoutAttachment('{image 1}', [image()], 3);

      // Assert
      expect(text).toBe('{image 1}');
    });
  });
});
