import { createContext } from 'react';

/** The random mark the page's own scripts are written with (`contentPolicy.ts`). There is none in a browser: it is taken out before a page is sent. */
export const ScriptMark = createContext<string | undefined>(undefined);
