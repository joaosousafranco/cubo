import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';

import { ToolRefusal } from '../office-tool/OfficeTool';
import { ActionJudge, type Point } from './ActionJudge';

const judge = new ActionJudge();

const PAY: Point = {
  url: 'http://localhost/pay',
  label: '- button "Pay" [ref=3]',
  x: 1,
  y: 2,
  scrolled: { x: 0, y: 0 },
};

describe('ActionJudge', () => {
  it('tells the same element doing the same thing from another', () => {
    // Act
    const same = [
      judge.sameRead(PAY, { ...PAY }),
      judge.sameRead(PAY, { ...PAY, label: '- button "Delete" [ref=3]' }),
      judge.sameRoute(PAY, { ...PAY, label: '- button "Delete" [ref=3]' }),
      judge.sameRoute(PAY, { ...PAY, form: 'http://localhost/other' }),
    ];

    // Assert
    expect(same).toEqual([true, false, true, false]);
  });

  it('asks again about what changed, and answers what was then approved', async () => {
    // Arrange
    const asked: number[] = [];

    // Act
    const [now] = await judge.landed(
      1,
      async () => Ok(2),
      (on, read) => on === read,
      async (on) => {
        asked.push(on);
        return Ok(undefined);
      },
    );

    // Assert
    expect([now, asked]).toEqual([2, [2]]);
  });

  it('stops at what cannot be read, what is refused and what keeps changing', async () => {
    // Arrange
    const no = new ToolRefusal('no');
    let count = 0;

    // Act
    const results = [
      await judge.landed(
        1,
        async () => Fail(no),
        () => true,
        async () => Ok(undefined),
      ),
      await judge.landed(
        1,
        async () => Ok(2),
        () => false,
        async () => Fail(no),
      ),
      await judge.landed(
        0,
        async () => Ok(count++),
        () => false,
        async () => Ok(undefined),
      ),
    ];

    // Assert
    expect([results.map(([, failure]) => failure?.message), count]).toEqual([
      ['no', 'no', expect.stringContaining('The page kept changing')],
      3,
    ]);
  });

  it('judges a press by what is at its point while the button is down', () => {
    // Arrange
    const covered = { ...PAY, landed: true, unread: ['covered:menu'] };

    // Act
    const presses = [
      judge.press(PAY, { ...PAY, landed: true }),
      judge.press(PAY, covered),
      judge.press(PAY, { ...PAY, shifted: true }),
      judge.press(PAY, undefined),
    ];

    // Assert
    expect(presses).toEqual([
      { shifted: false, reaches: true, under: false, cameOver: false, onIt: true },
      { shifted: false, reaches: false, under: true, cameOver: true, onIt: true },
      { shifted: true, reaches: false, under: false, cameOver: false, onIt: false },
      { shifted: false, reaches: false, under: false, cameOver: false, onIt: false },
    ]);
  });
});
