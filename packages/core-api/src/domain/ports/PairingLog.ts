/** Where the office tells the person that a console pairing went wrong in a way they should know. */
export abstract class PairingLog {
  /** A link's code was shown a second time while it was still good: the key it was swapped for is gone. */
  abstract codeReused(): void;
}
