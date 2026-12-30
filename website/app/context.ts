import { createContext } from 'react-router';

import type { CatalogueEnv } from './catalogue';

/** The Worker's settings, given to every page's loader (`workers/app.ts`). */
export const catalogueEnv = createContext<CatalogueEnv>();
