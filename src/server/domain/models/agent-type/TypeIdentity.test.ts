import { fallbackTitle, MAX_TYPE_DESCRIPTION, parseTypeIdentity, typeIdentityInstruction } from './TypeIdentity';

describe('TypeIdentity', () => {
  describe('typeIdentityInstruction', () => {
    it('asks for a title and a description of the instructions, in two labelled lines', () => {
      // Act
      const instruction = typeIdentityInstruction('  Review every change for security  ');

      // Assert
      expect({
        title: instruction.includes('Title:'),
        description: instruction.includes('Description:'),
        quotes: instruction.endsWith('Review every change for security'),
      }).toEqual({ title: true, description: true, quotes: true });
    });
  });

  describe('parseTypeIdentity', () => {
    it('reads a well-formed answer', () => {
      // Act
      const identity = parseTypeIdentity('Title: Security reviewer\nDescription: Reviews changes for security.');

      // Assert
      expect(identity).toEqual({ title: 'Security reviewer', description: 'Reviews changes for security.' });
    });

    it('reads a messy answer: Markdown, any case, quotes, a full stop and a title too long', () => {
      // Arrange
      const answer = [
        'Sure! Here it is:',
        '**title:** "Senior payments and refunds reconciliation specialist."',
        '- DESCRIPTION: `Keeps the books straight`',
      ].join('\n');

      // Act
      const identity = parseTypeIdentity(answer);

      // Assert
      expect(identity).toEqual({
        title: 'Senior payments and refunds…',
        description: 'Keeps the books straight',
      });
    });

    it('cuts a long title with no spaces at forty characters', () => {
      // Act
      const identity = parseTypeIdentity(`Title: ${'x'.repeat(60)}`);

      // Assert
      expect(identity.title?.length).toBe(40);
    });

    it('cuts a long description at the length a type’s description may have', () => {
      // Act
      const identity = parseTypeIdentity(`Description: ${'y'.repeat(3000)}`);

      // Assert
      expect(identity.description?.length).toBe(MAX_TYPE_DESCRIPTION);
    });

    it('keeps a description exactly as long as a type’s description may be', () => {
      // Arrange
      const description = 'y'.repeat(MAX_TYPE_DESCRIPTION);

      // Act
      const identity = parseTypeIdentity(`Description: ${description}`);

      // Assert
      expect(identity.description).toBe(description);
    });

    it('reads nothing from an empty or unlabelled answer', () => {
      // Act
      const identities = [parseTypeIdentity(''), parseTypeIdentity('A reviewer\nTitle:  \nDescription: ""')];

      // Assert
      expect(identities).toEqual([{}, {}]);
    });
  });

  describe('fallbackTitle', () => {
    it.each([
      ['Review pull requests for security', 'Review pull requests for security'],
      ['# You are a tester.\nYou test things.', 'You are a tester'],
      ['  \n- **Write** the docs! Then more.', 'Write the docs'],
      ['Keep the payments ledger and the refunds reconciled every single day', 'Keep the payments ledger and the…'],
      ['###', 'Agent type'],
    ])('gives %j the title %j', (instructions, title) => {
      // Act
      const fallback = fallbackTitle(instructions);

      // Assert
      expect(fallback).toBe(title);
    });
  });
});
