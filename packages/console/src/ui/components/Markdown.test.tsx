import { screen } from '@testing-library/react';
import { renderWithOffice } from '../../../test/renderWithOffice';
import { Markdown } from './Markdown';

const SHOT = `${window.location.origin}/api/raw/token/floor-1/workspace-1/shot.png`;

function show(text: string) {
  return renderWithOffice(<Markdown text={text} />);
}

describe('Markdown', () => {
  describe('images', () => {
    it('shows a remote image as a link with its address, and never as a picture', () => {
      // Act
      const { container } = show('![a chart](https://pictures.example/chart.png?x=1)');

      // Assert
      const link = screen.getByRole('link');
      expect({
        pictures: container.querySelectorAll('img').length,
        href: link.getAttribute('href'),
        link: link.textContent,
        text: container.textContent,
      }).toEqual({
        pictures: 0,
        href: 'https://pictures.example/chart.png?x=1',
        link: 'https://pictures.example/chart.png?x=1',
        text: 'a chart https://pictures.example/chart.png?x=1',
      });
    });

    it('shows a remote image with no description as just its link', () => {
      // Act
      const { container } = show('![](http://pictures.example/a.png)');

      // Assert
      expect({
        pictures: container.querySelectorAll('img').length,
        text: container.textContent,
      }).toEqual({ pictures: 0, text: 'http://pictures.example/a.png' });
    });

    it('shows an image whose address leaves the office without a scheme as a link', () => {
      // Act
      const { container } = show('![x](//pictures.example/a.png)');

      // Assert
      expect({
        pictures: container.querySelectorAll('img').length,
        href: screen.getByRole('link').getAttribute('href'),
      }).toEqual({ pictures: 0, href: `${window.location.protocol}//pictures.example/a.png` });
    });

    it('shows a remote image inside a link as links, not a picture', () => {
      // Act
      const { container } = show('[![x](https://pictures.example/a.png)](https://example.com)');

      // Assert
      expect(container.querySelectorAll('img').length).toBe(0);
    });

    it('shows an image the office serves, by its absolute address', () => {
      // Act
      const { container } = show(`![screenshot](${SHOT})`);

      // Assert
      const picture = container.querySelector('img');
      expect({ src: picture?.getAttribute('src'), alt: picture?.getAttribute('alt') }).toEqual({
        src: SHOT,
        alt: 'screenshot',
      });
    });

    it('shows an image the office serves, by a path of its own', () => {
      // Act
      const { container } = show('![screenshot](/api/raw/token/floor-1/workspace-1/shot.png)');

      // Assert
      expect(container.querySelector('img')?.getAttribute('src')).toBe(
        `${window.location.origin}/api/raw/token/floor-1/workspace-1/shot.png`,
      );
    });

    it('shows an image the office serves with no description as a picture with an empty one', () => {
      // Act
      const { container } = show(`![](${SHOT})`);

      // Assert
      expect(container.querySelector('img')?.getAttribute('alt')).toBe('');
    });

    it.each([
      ['data:image/png;base64,iVBORw0KGgo=', 'data: pictures'],
      ['javascript:alert(1)', 'a script'],
      ['file:///etc/passwd', 'a file'],
      ['mailto:ada@example.com', 'a mail address'],
    ])('shows neither a picture nor a link for %s (%s)', (address) => {
      // Act
      const { container } = show(`![hidden](${address})`);

      // Assert
      expect({
        pictures: container.querySelectorAll('img').length,
        links: screen.queryAllByRole('link').length,
        text: container.textContent,
      }).toEqual({ pictures: 0, links: 0, text: 'hidden' });
    });

    const { protocol, hostname, port } = window.location;
    const OTHER_PORT = `${Number(port || 80) + 1}`;
    it.each([
      [
        'the office host as user info',
        `![a](${protocol}//${window.location.host}@evil.example/x.png)`,
        `${protocol}//${window.location.host}@evil.example/x.png`,
      ],
      [
        'the office host on another port',
        `![a](${protocol}//${hostname}:${OTHER_PORT}/x.png)`,
        `${protocol}//${hostname}:${OTHER_PORT}/x.png`,
      ],
      ['upper case', '![a](HTTP://EVIL.EXAMPLE/X.PNG)', 'http://evil.example/X.PNG'],
      ['a tab inside', '![a](<https://evil.example/x\t.png>)', 'https://evil.example/x%09.png'],
      ['a reference', '![a][r]\n\n[r]: https://evil.example/x.png', 'https://evil.example/x.png'],
    ])('shows a link, never a picture, for an image address with %s', (_name, markdown, href) => {
      // Act
      const { container } = show(markdown);

      // Assert
      expect({
        pictures: container.querySelectorAll('img').length,
        href: screen.getByRole('link').getAttribute('href'),
      }).toEqual({ pictures: 0, href });
    });

    it('keeps a backslash host on the office, never on the network', () => {
      // Act
      const { container } = show('![a](\\\\evil.example/x.png)');

      // Assert
      const sources = [...container.querySelectorAll('img')].map(
        (picture) => new URL(picture.getAttribute('src') ?? '').origin,
      );
      expect(sources).toEqual([window.location.origin]);
    });

    it('shows an address with a leading space as text, never a picture', () => {
      // Act
      const { container } = show('![a](< https://evil.example/x.png>)');

      // Assert
      expect({
        pictures: container.querySelectorAll('img').length,
        text: container.textContent,
      }).toEqual({ pictures: 0, text: 'a' });
    });

    it('does not render raw HTML as a picture', () => {
      // Act
      const { container } = show('<img src="https://evil.example/x.png">');

      // Assert
      expect(container.querySelectorAll('img').length).toBe(0);
    });

    it('shows nothing for an image with no address', () => {
      // Act
      const { container } = show('![](<>)');

      // Assert
      expect({
        pictures: container.querySelectorAll('img').length,
        text: container.textContent,
      }).toEqual({
        pictures: 0,
        text: '',
      });
    });
  });
});
