import { colleagueMessage } from './ColleagueMessages';

describe('colleagueMessage', () => {
  it('shows a brief without the office’s note on who gave it', () => {
    // Act
    const brief = colleagueMessage(
      'Test the rounding\n\nIn src/vat.ts\n\nA sub-task from Rui (Software Engineer), part of the task "Fix VAT". When…',
      { kind: 'brief', name: 'Rui (Software Engineer)' },
    );
    const plain = colleagueMessage(' Test it ', { kind: 'brief', name: 'Rui (Software Engineer)' });

    // Assert
    expect({ brief, plain: plain.body }).toEqual({
      brief: { kind: 'brief', name: 'Rui (Software Engineer)', body: 'Test the rounding\n\nIn src/vat.ts' },
      plain: 'Test it',
    });
  });

  it('shows a report’s reply, or nothing when the sub-task ended without one', () => {
    // Act
    const report = colleagueMessage(
      'Ana (Tester) finished the sub-task "Test it" and reports:\n\nAll green.\n\nTwo fixed.',
      {
        kind: 'report',
        name: 'Ana (Tester)',
      },
    );
    const silent = colleagueMessage('Ana (Tester) ended the sub-task "Test it" without a reply.', {
      kind: 'report',
      name: 'Ana (Tester)',
    });

    // Assert
    expect({ report, silent }).toEqual({
      report: { kind: 'report', name: 'Ana (Tester)', body: 'All green.\n\nTwo fixed.' },
      silent: { kind: 'report', name: 'Ana (Tester)' },
    });
  });
});
