import { GitBranch } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { registryName } from '../../../domain/models/Selectors';
import { useSnapshot } from '../../app/OfficeHooks';
import { Badge } from '../../components/primitives/badge';

/** The tag of a skill or agent type a registry brings: where it comes from. */
export function RegistryBadge({ registry }: { registry: string }) {
  const { t } = useTranslation();
  const name = registryName(useSnapshot(), registry);
  return (
    <Badge variant="outline" className="max-w-full">
      <GitBranch aria-hidden />
      <span className="truncate">{t('library.fromRegistry', { name })}</span>
    </Badge>
  );
}
