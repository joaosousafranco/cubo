import { useInjection } from '@jsfsi-core/ts-react';
import { useTranslation } from 'react-i18next';

import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { Button } from '../primitives/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../primitives/dialog';
import { usePairingPrompt } from './usePairingPrompt';

/**
 * Shown when something that needs the paired console was clicked and the office does not hold this browser's key. The click
 * is not sent again: the person pairs, then clicks once more. It closes by itself when another tab brings a key.
 */
export function PairAgainDialog() {
  const { t } = useTranslation();
  const store = useInjection(OfficeStore);
  const { dialog } = usePairingPrompt();
  return (
    <Dialog open={dialog} onOpenChange={(open) => !open && store.dismissPairingDialog()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('pairing.again.title')}</DialogTitle>
          <DialogDescription>
            {t('pairing.again.dialog')} {t('pairing.again.how')}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button onClick={() => store.dismissPairingDialog()}>{t('pairing.again.close')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
