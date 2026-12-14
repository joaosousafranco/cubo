import { createContext, useContext } from 'react';

/**
 * The look of the view a surface is opened from. Popovers, dialogs, sheets, menus and hints opened inside a view that has
 * a look of its own carry it as `data-look`, so they can take that look on; anywhere else they keep the app's own.
 */
export const SurfaceLook = createContext<string | undefined>(undefined);

/** The look surfaces opened here take on, if any. */
export const useSurfaceLook = () => useContext(SurfaceLook);
