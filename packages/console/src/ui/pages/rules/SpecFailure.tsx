/** Why the office refused a spec change, shown where it was asked. */
export function SpecFailure({ message }: { message: string | undefined }) {
  return message ? (
    <p role="alert" className="text-sm text-destructive">
      {message}
    </p>
  ) : null;
}
