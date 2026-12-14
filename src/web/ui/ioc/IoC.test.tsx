import { render, screen } from '@testing-library/react';

import { IoCContextProvider, useInjection } from './IoC';

class Greeter {
  constructor(readonly greeting: string) {}
}

class Speaker {
  constructor(private readonly greeter: Greeter) {}
  speak() {
    return `${this.greeter.greeting}!`;
  }
}

function Speech() {
  return <p>{useInjection(Speaker).speak()}</p>;
}

describe('IoC', () => {
  it('provides instances and values built from other bindings', () => {
    // Act
    render(
      <IoCContextProvider
        bindings={[
          { type: Greeter, instance: new Greeter('Hello') },
          { type: Speaker, dynamicValue: (context) => new Speaker(context.get(Greeter)) },
        ]}
      >
        <Speech />
      </IoCContextProvider>,
    );

    // Assert
    expect(screen.getByText('Hello!')).toBeInTheDocument();
  });

  it('explains when there is no provider', () => {
    // Arrange
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    // Act
    const rendering = () => render(<Speech />);

    // Assert
    expect(rendering).toThrow('useInjection needs an IoCContextProvider above it.');
  });
});
