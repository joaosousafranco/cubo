/** Whether a harness has someone signed in, as its agent says. */
export const SIGN_IN_STATES = ['signedIn', 'signedOut', 'notNeeded', 'unknown'] as const;
export type SignInState = (typeof SIGN_IN_STATES)[number];

/** An account a harness is signed in with: its label and the person's name, never their address. */
export type HarnessAccount = {
  readonly label: string;
  readonly name?: string;
  readonly active: boolean;
};

/** Who a harness is signed in as, and whether the office can sign it out. */
export type HarnessSignIn = {
  readonly state: SignInState;
  readonly accounts: readonly HarnessAccount[];
  readonly canSignOut: boolean;
};

/** One harness's sign-in, for the profile menu; `problem` says why the office could not ask it. */
export type HarnessSignInView = HarnessSignIn & {
  readonly harnessId: string;
  readonly problem?: string;
};
