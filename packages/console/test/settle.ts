import { act } from '@testing-library/react';

/** Lets every answer the office already owes land, inside act: for a test with nothing on screen to wait for. */
export function settle(): Promise<void> {
  return act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
}
