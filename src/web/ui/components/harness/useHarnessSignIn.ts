import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { useCommand } from '../../app/OfficeHooks';

/**
 * Signs a harness in with one of the methods its agent offers: tells the reader a sign-in window may open, which method
 * waits, and whether it worked.
 */
export function useHarnessSignIn(harnessId: string) {
  const { t } = useTranslation();
  const command = useCommand();
  const [signingIn, setSigningIn] = useState<string | undefined>(undefined);
  const signIn = async (methodId: string): Promise<boolean> => {
    setSigningIn(methodId);
    toast.info(t('harnesses.signInHint'));
    const [, failure] = await command('harnesses.authenticate', { harnessId, methodId });
    setSigningIn(undefined);
    if (!failure) toast.success(t('harnesses.signedIn'));
    return !failure;
  };
  return { signingIn, signIn };
}
