import {
  type Attachment,
  attachmentInfo,
  attachmentKind,
  attachmentLabels,
  attachmentProblem,
  composeWithLegend,
  decodedBytes,
  describeAttachmentProblem,
  imageMediaType,
  MAX_ATTACHMENT_BYTES,
  withoutAttachment,
} from './Attachments';

const image = (name = 'shot.png'): Attachment => ({ name, mediaType: 'image/png', data: 'aGk=' });
const file = (name = 'notes.txt'): Attachment => ({ name, mediaType: 'text/plain', data: 'aGk=' });
const base64Of = (bytes: number) => 'A'.repeat(Math.ceil(bytes / 3) * 4);

describe('Attachments', () => {
  it.each([
    [{ name: 'a.bin', mediaType: 'image/svg+xml' }, 'image'],
    [{ name: 'Photo.JPG', mediaType: '' }, 'image'],
    [{ name: 'data.csv', mediaType: 'text/csv' }, 'file'],
  ] as const)('tells an image from another file: %j', (attachment, kind) => {
    // Act
    const result = attachmentKind(attachment);

    // Assert
    expect(result).toBe(kind);
  });

  it.each([
    [{ name: 'a.png', mediaType: 'image/webp' }, 'image/webp'],
    [{ name: 'Photo.JPG', mediaType: '' }, 'image/jpeg'],
    [{ name: 'noext', mediaType: '' }, 'image/png'],
  ])('knows the media type of an image: %j', (attachment, type) => {
    // Act
    const result = imageMediaType(attachment);

    // Assert
    expect(result).toBe(type);
  });

  it('keeps only the name and kind for the transcript', () => {
    // Act
    const info = attachmentInfo(image());

    // Assert
    expect(info).toEqual({ name: 'shot.png', kind: 'image' });
  });

  it.each([
    ['aGk=', 2],
    ['aA==', 1],
    ['aGVs', 3],
  ])('measures %s as %i bytes', (base64, bytes) => {
    // Act
    const result = decodedBytes(base64);

    // Assert
    expect(result).toBe(bytes);
  });

  it.each([
    ['too many', Array.from({ length: 21 }, () => file()), 'A message can have at most 20 attachments.'],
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
  ])('refuses %s', (_case, attachments, message) => {
    // Act
    const problem = attachmentProblem(attachments);

    // Assert
    expect(problem && describeAttachmentProblem(problem)).toBe(message);
  });

  it('accepts attachments within the limits', () => {
    // Act
    const problem = attachmentProblem([image(), file()]);

    // Assert
    expect(problem).toBeUndefined();
  });

  it('numbers images and other files apart', () => {
    // Act
    const labels = attachmentLabels([image(), file(), image('b.png')]);

    // Assert
    expect(labels).toEqual(['image 1', 'file 1', 'image 2']);
  });

  it('adds one line naming each attachment by its label, with where a file was put', () => {
    // Act
    const text = composeWithLegend('Compare {image 1} with {file 1}', [image(), file()], (index) =>
      index === 1 ? '.cubo/attachments/notes.txt' : undefined,
    );

    // Assert
    expect(text).toBe(
      'Compare {image 1} with {file 1}\n\n[Attached to this message, in order: {image 1} shot.png; {file 1} notes.txt (at .cubo/attachments/notes.txt).]',
    );
  });

  it('names attachments without saying where, when nobody put them anywhere', () => {
    // Act
    const text = composeWithLegend('See', [image()]);

    // Assert
    expect(text).toBe('See\n\n[Attached to this message, in order: {image 1} shot.png.]');
  });

  it('leaves a message without attachments as it is', () => {
    // Act
    const text = composeWithLegend('Just text', []);

    // Assert
    expect(text).toBe('Just text');
  });

  it('drops the label of a removed attachment and moves the later ones of its kind down', () => {
    // Arrange
    const attachments = [image('a.png'), file(), image('b.png'), image('c.png')];

    // Act
    const text = withoutAttachment('{image 1} {file 1} {image 2} then {image 3}', attachments, 2);

    // Assert
    expect(text).toBe('{image 1} {file 1}  then {image 2}');
  });

  it('leaves the text alone for an attachment that is not there', () => {
    // Act
    const text = withoutAttachment('{image 1}', [image()], 3);

    // Assert
    expect(text).toBe('{image 1}');
  });
});
