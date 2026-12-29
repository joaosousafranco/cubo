import { act, screen, within } from '@testing-library/react';

import { aSnapshot } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import i18n from '../../i18n/i18n';
import { DOCS_MEDIA_URL } from './DocsCatalogue';
import { DocsPage } from './DocsPage';

function renderDocs(route = '/docs', overrides: Parameters<typeof aSnapshot>[0] = {}) {
  return renderWithOffice(<DocsPage />, {
    route,
    path: '/docs',
    snapshot: aSnapshot(overrides),
  });
}

const RULE_QUESTIONS = {
  en: [/^How do I write a rule in my own words/, /^What does the rule reviewer see and decide/],
  pt: [/^Como escrevo uma regra nas minhas palavras/, /^O que vê e decide o revisor de regras/],
};

describe('DocsPage', () => {
  describe('Render', () => {
    it('shows the first steps, the sections and the videos', () => {
      // Act
      renderDocs();

      // Assert
      expect(screen.getByRole('heading', { name: 'Docs', level: 1 })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'First steps' })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Videos' })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Giving work' })).toBeInTheDocument();
      expect(
        within(screen.getByRole('navigation', { name: 'Sections' })).getAllByRole('link'),
      ).toHaveLength(10);
    });

    it('scrolls inside the shell, which clips its content', () => {
      // Act
      renderDocs();

      // Assert
      const page = screen.getByRole('heading', { name: 'Docs', level: 1 }).closest('.flex-col');
      expect(
        ['min-h-0', 'flex-1', 'overflow-y-auto'].map((name) => page?.classList.contains(name)),
      ).toEqual([true, true, true]);
    });

    it('names buttons as the screen does, set apart as chips', () => {
      // Act
      renderDocs();

      // Assert
      expect(screen.getByText('Add floor')).toHaveClass('rounded-md');
    });

    it('opens no question until one is chosen', () => {
      // Act
      renderDocs();

      // Assert
      expect(screen.getByRole('button', { name: /^How do I give a task/ })).toHaveAttribute(
        'aria-expanded',
        'false',
      );
    });
  });

  describe('Behavior', () => {
    it('opens a question to show its steps and tips, and one at a time', async () => {
      // Arrange
      const { user } = renderDocs();

      // Act
      await user.click(screen.getByRole('button', { name: /^How do I give a task/ }));
      await user.click(screen.getByRole('button', { name: /^How do I attach images or files/ }));

      // Assert
      expect(screen.getByText(/Up to 20 files/)).toBeVisible();
      expect(screen.queryByText(/The dialog tells you/)).not.toBeInTheDocument();
    });

    it('filters the questions as you type, ignoring accents and capitals, and opens the first match', async () => {
      // Arrange
      await act(() => i18n.changeLanguage('pt-PT'));
      const { user } = renderDocs();

      // Act
      await user.type(screen.getByRole('searchbox'), 'REVISAO concluido');

      // Assert
      expect(
        screen.getByRole('button', { name: /^Como reviso o trabalho concluído/ }),
      ).toHaveAttribute('aria-expanded', 'true');
      expect(screen.queryByRole('heading', { name: 'Primeiros passos' })).not.toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Vídeos' })).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /^Como dou uma tarefa/ }),
      ).not.toBeInTheDocument();
    });

    it.each([
      ['marketing', /^How do I run a growth and marketing strategy/],
      ['customer', /^How do I handle customer support/],
      ['support', /^How do I handle customer support/],
    ])('finds the use case for “%s”', async (word, question) => {
      // Arrange
      const { user } = renderDocs();

      // Act
      await user.type(screen.getByRole('searchbox'), word);

      // Assert
      expect(screen.getByRole('button', { name: question })).toBeVisible();
    });

    it('finds the support use case as “suporte” in Portuguese', async () => {
      // Arrange
      await act(() => i18n.changeLanguage('pt-PT'));
      const { user } = renderDocs();

      // Act
      await user.type(screen.getByRole('searchbox'), 'suporte');

      // Assert
      expect(
        screen.getByRole('button', { name: /^Como trato do suporte a clientes/ }),
      ).toBeVisible();
    });

    it('requires every word to match', async () => {
      // Arrange
      const { user } = renderDocs();

      // Act
      await user.type(screen.getByRole('searchbox'), 'merge pull');

      // Assert
      expect(
        screen.getByRole('button', { name: /^How do I merge, or ask for a pull request/ }),
      ).toBeVisible();
      expect(
        screen.queryByRole('button', { name: /^How do I give a task/ }),
      ).not.toBeInTheDocument();
    });

    it('keeps the question you opened while it still matches the search', async () => {
      // Arrange
      const { user } = renderDocs();
      await user.type(screen.getByRole('searchbox'), 'task');

      // Act
      await user.click(screen.getByRole('button', { name: /^How do I give a task/ }));

      // Assert
      expect(screen.getByRole('button', { name: /^How do I give a task/ })).toHaveAttribute(
        'aria-expanded',
        'true',
      );
    });

    it('says when nothing matches, and shows all sections again', async () => {
      // Arrange
      const { user } = renderDocs();
      await user.type(screen.getByRole('searchbox'), 'xyzzy');

      // Act
      const none = screen.getByText('Nothing matches “xyzzy”.');
      await user.click(screen.getByRole('button', { name: 'Show all sections' }));

      // Assert
      expect(none).not.toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'First steps' })).toBeInTheDocument();
      expect(screen.getByRole('searchbox')).toHaveValue('');
    });

    it('opens the question a link names and brings it into view', () => {
      // Arrange
      const scrollIntoView = vi.fn();
      Element.prototype.scrollIntoView = scrollIntoView;

      // Act
      renderDocs('/docs#work-newTask');

      // Assert
      expect(screen.getByRole('button', { name: /^How do I give a task/ })).toHaveAttribute(
        'aria-expanded',
        'true',
      );
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'start' });
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    });

    it('opens the video a link names, without playing it', () => {
      // Act
      renderDocs('/docs#videos-review');

      // Assert
      const player = screen.getByLabelText('Review and merge');
      expect(player.tagName).toBe('VIDEO');
      expect(player).toHaveAttribute('src', `${DOCS_MEDIA_URL}/cubo-review-en.mp4`);
      expect(player).not.toHaveAttribute('autoplay');
    });

    it.each([
      ['en', RULE_QUESTIONS.en],
      ['pt-PT', RULE_QUESTIONS.pt],
    ])(
      'answers about rules in your own words when they are in force, in %s',
      async (language, questions) => {
        // Arrange
        await act(() => i18n.changeLanguage(language));

        // Act
        renderDocs('/docs', { sentenceRules: true });

        // Assert
        for (const name of questions) expect(screen.getByRole('button', { name })).toBeVisible();
      },
    );

    it('opens the rule reviewer question a link names', () => {
      // Act
      renderDocs('/docs#library-reviewer', { sentenceRules: true });

      // Assert
      expect(screen.getByRole('button', { name: RULE_QUESTIONS.en[1] })).toHaveAttribute(
        'aria-expanded',
        'true',
      );
      expect(screen.getByText(/Hard limits come first/)).toBeVisible();
    });

    it('leaves out the questions about rules in your own words while they are not in force', () => {
      // Act
      renderDocs('/docs#library-reviewer');

      // Assert
      for (const name of RULE_QUESTIONS.en)
        expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    });

    it('does not find them by searching while they are not in force', async () => {
      // Arrange
      const { user } = renderDocs();

      // Act
      await user.type(screen.getByRole('searchbox'), 'rule reviewer');

      // Assert
      expect(screen.getByText('Nothing matches “rule reviewer”.')).toBeInTheDocument();
    });

    it('ignores a link to something that is not on the page', () => {
      // Act
      renderDocs('/docs#nothing-here');

      // Assert
      expect(document.querySelector('video')).toBeNull();
      expect(screen.getByRole('heading', { name: 'First steps' })).toBeInTheDocument();
    });

    it('plays a video when its still image is chosen, closing any other', async () => {
      // Arrange
      const { user } = renderDocs();

      // Act
      await user.click(screen.getByRole('button', { name: 'Watch: Give a task' }));
      await user.click(screen.getByRole('button', { name: 'Watch: Review and merge' }));

      // Assert
      const players = [...document.querySelectorAll('video')];
      expect(players.map((player) => player.getAttribute('src'))).toEqual([
        `${DOCS_MEDIA_URL}/cubo-review-en.mp4`,
      ]);
      expect(players[0]?.autoplay).toBe(true);
      expect(screen.getByRole('button', { name: 'Watch: Give a task' })).toBeInTheDocument();
    });

    it('closes the player and shows the still image again', async () => {
      // Arrange
      const { user } = renderDocs();
      await user.click(screen.getByRole('button', { name: 'Watch: Give a task' }));

      // Act
      await user.click(screen.getByRole('button', { name: 'Close video' }));

      // Assert
      expect(document.querySelector('video')).toBeNull();
      expect(screen.getByRole('button', { name: 'Watch: Give a task' })).toBeInTheDocument();
    });

    it('offers the open player’s file in a tab of its own', async () => {
      // Arrange
      const { user } = renderDocs();

      // Act
      await user.click(screen.getByRole('button', { name: 'Watch: Give a task' }));

      // Assert
      expect(screen.getByRole('link', { name: 'Open video' })).toHaveAttribute(
        'href',
        `${DOCS_MEDIA_URL}/cubo-giveTask-en.mp4`,
      );
    });

    it('copies the link to a question', async () => {
      // Arrange
      const { user } = renderDocs();
      const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
      await user.click(screen.getByRole('button', { name: /^How do I give a task/ }));

      // Act
      await user.click(
        screen.getByRole('button', { name: /Copy the link to How do I give a task/ }),
      );

      // Assert
      expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/#work-newTask`);
    });

    it('copies the link to a video', async () => {
      // Arrange
      const { user } = renderDocs();
      const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
      await user.click(screen.getByRole('button', { name: 'Watch: Give a task' }));

      // Act
      await user.click(screen.getByRole('button', { name: 'Copy the link to Give a task' }));

      // Assert
      expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/#videos-giveTask`);
    });

    it('follows the console’s language, texts and recordings alike', async () => {
      // Arrange
      const { user } = renderDocs();
      await user.click(screen.getByRole('button', { name: 'Watch: Give a task' }));

      // Act
      await act(() => i18n.changeLanguage('pt-PT'));

      // Assert
      expect(screen.getByRole('heading', { name: 'Documentação', level: 1 })).toBeInTheDocument();
      expect(screen.getByLabelText('Dar uma tarefa')).toHaveAttribute(
        'src',
        `${DOCS_MEDIA_URL}/cubo-giveTask-pt.mp4`,
      );
    });
  });
});
