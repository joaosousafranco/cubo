import { CustomLogger } from '@jsfsi-core/ts-nestjs';
import { LoggedEventAudit } from './LoggedEventAudit';

describe('LoggedEventAudit', () => {
  it('writes a refusal as one line of JSON that a sender’s text cannot split', () => {
    // Arrange
    const log = vi.spyOn(CustomLogger.prototype, 'log').mockImplementation(() => undefined);
    const audit = new LoggedEventAudit();

    // Act
    audit.refused({ at: '2026-12-11T10:00:00.000Z', code: 'unauthorized', type: 'a\nb\u001b[31m' });

    // Assert
    const line = String(log.mock.calls[0]?.[0]);
    expect({
      lines: line.split('\n').length,
      parsed: JSON.parse(line),
    }).toEqual({
      lines: 1,
      parsed: {
        event: 'refused',
        at: '2026-12-11T10:00:00.000Z',
        code: 'unauthorized',
        type: 'a\nb\u001b[31m',
      },
    });
  });
});
