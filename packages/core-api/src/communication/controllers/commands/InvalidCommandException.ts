/** A command whose input does not match its schema; `CommandExceptionFilter` answers it inside the envelope. */
export class InvalidCommandException extends Error {
  override readonly name = 'InvalidCommandException';
}
