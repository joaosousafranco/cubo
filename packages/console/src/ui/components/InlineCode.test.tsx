import { render } from '@testing-library/react';

import { InlineCode } from './InlineCode';

describe('InlineCode', () => {
  it('shows words in backticks as code, without their backticks', () => {
    // Act
    const { container } = render(
      <p>
        <InlineCode text="Needs `gemini` on your PATH, or `npx gemini`. A lone ` stays." />
      </p>,
    );

    // Assert
    expect({
      text: container.textContent,
      code: [...container.querySelectorAll('code')].map((code) => code.textContent),
    }).toEqual({
      text: 'Needs gemini on your PATH, or npx gemini. A lone ` stays.',
      code: ['gemini', 'npx gemini'],
    });
  });
});
