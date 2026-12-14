import { Container, type ResolutionContext, type ServiceIdentifier } from 'inversify';
import { createContext, type ReactNode, useContext, useMemo } from 'react';

/** How one dependency is provided: a ready instance, or built on first use from the others. */
export type BindingType<T> =
  | { readonly type: ServiceIdentifier<T>; readonly instance: T }
  | { readonly type: ServiceIdentifier<T>; readonly dynamicValue: (context: ResolutionContext) => T };

const IoCContext = createContext<Container | undefined>(undefined);

export function IoCContextProvider({
  bindings,
  children,
}: {
  bindings: readonly BindingType<unknown>[];
  children: ReactNode;
}) {
  const container = useMemo(() => {
    const created = new Container({ defaultScope: 'Singleton' });
    for (const binding of bindings) {
      if ('instance' in binding) created.bind(binding.type).toConstantValue(binding.instance);
      else created.bind(binding.type).toDynamicValue(binding.dynamicValue);
    }
    return created;
  }, [bindings]);
  return <IoCContext.Provider value={container}>{children}</IoCContext.Provider>;
}

export function useInjection<T>(type: ServiceIdentifier<T>): T {
  const container = useContext(IoCContext);
  if (!container) throw new Error('useInjection needs an IoCContextProvider above it.');
  return container.get<T>(type);
}
