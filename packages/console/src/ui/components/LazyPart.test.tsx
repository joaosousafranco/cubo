import { screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { renderWithOffice } from '../../../test/renderWithOffice';
import { LazyPart } from './LazyPart';
import { LazySource } from './LazySource';

type Loaded = (props: { name: string }) => ReactNode;

const loaded: Loaded = ({ name }) => <p>Hello {name}</p>;

describe('LazyPart', () => {
  it('shows a loading line, then the part with its props', async () => {
    // Arrange
    const source = new LazySource(async () => loaded);

    // Act
    renderWithOffice(<LazyPart source={source} props={{ name: 'Ada' }} />);
    const first = screen.getByText('Loading…').textContent;

    // Assert
    expect(await screen.findByText('Hello Ada')).toBeInTheDocument();
    expect(first).toBe('Loading…');
  });

  it('keeps a part that fails to load to itself, and loads it again when asked', async () => {
    // Arrange
    // React writes what a boundary catches to the console: expected here.
    const reported = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const load = vi
      .fn<() => Promise<Loaded>>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch dynamically imported module'))
      .mockResolvedValue(loaded);
    const source = new LazySource(load);
    const { user } = renderWithOffice(
      <>
        <p>The rest of the office</p>
        <LazyPart source={source} props={{ name: 'Ada' }} />
      </>,
    );

    // Act
    const failure = (await screen.findByRole('alert')).textContent;
    const around = screen.getByText('The rest of the office').textContent;
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    // Assert
    expect(await screen.findByText('Hello Ada')).toBeInTheDocument();
    expect({ failure, around, loads: load.mock.calls.length }).toEqual({
      failure: 'This part did not load. If it fails again, reload the page.Try again',
      around: 'The rest of the office',
      loads: 2,
    });
    reported.mockRestore();
  });
});
