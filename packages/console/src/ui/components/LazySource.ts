import { lazy, type ReactNode } from 'react';

/** The code of a part, loaded when it is first shown. React keeps a failed load for good: `renew` makes it load again. */
export class LazySource<Props extends object> {
  private part: ReturnType<typeof this.make>;

  constructor(private readonly load: () => Promise<(props: Props) => ReactNode>) {
    this.part = this.make();
  }

  get component() {
    return this.part;
  }

  renew(): void {
    this.part = this.make();
  }

  private make() {
    return lazy(() => this.load().then((loaded) => ({ default: loaded })));
  }
}
