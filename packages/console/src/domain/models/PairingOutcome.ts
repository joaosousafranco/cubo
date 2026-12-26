/**
 * How this browser stands with the office: paired (it holds the office's key), or not, and when a link was opened, why it
 * did not work: its code had been used already, or its time was up.
 */
export type PairingOutcome = 'paired' | 'unpaired' | 'used' | 'expired';
