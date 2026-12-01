/**
 * The link to `/dive/[id]/edit`, which the dive page's *Edit* pushes and the route reads the
 * dive's id back out of.
 *
 * One module owns the link's name and shape so that `src/app/**`, which holds nothing but thin
 * routes and carries no tests of its own by this repo's convention, never retypes a path no test
 * could cover. `leaveScreen.ts` next door exists for the same reason: one owner beats one copy
 * per screen. Before issue #40 this module also carried an `openAs` param and the
 * *Complete dive* link built on it; the form has no Logged/Planned control now, so both went
 * with their last caller.
 */
export interface EditDiveHref {
  /** The route template, not an interpolated path. expo-router's typed routes
   * (`app.config.ts`'s `experiments.typedRoutes`) check this against the routes that
   * actually exist on disk, and additionally require the `id` param — the same guarantee
   * `DivesScreen`'s own `logDive` records at length for its absolute `/dive/new`, kept
   * rather than traded away for string interpolation. */
  pathname: '/dive/[id]/edit';
  params: { id: string };
}

/** Editing a dive as it stands. */
export function editDiveHref(id: string): EditDiveHref {
  return { pathname: '/dive/[id]/edit', params: { id } };
}

/**
 * The link to `/dive/[id]/fill` — the "Fill in" page (issue #40) that shows only what a dive
 * is still missing. Its own route rather than a param on `/edit`, so the form needs no
 * second way to be told what it is: `mode` comes from which route rendered it.
 */
export interface FillDiveHref {
  /** The route template, checked by typed routes against `src/app/dive/[id]/fill.tsx`. */
  pathname: '/dive/[id]/fill';
  params: { id: string };
}

export function fillDiveHref(id: string): FillDiveHref {
  return { pathname: '/dive/[id]/fill', params: { id } };
}

/**
 * The link to `/dive/[id]/profile` — the *Add profile* page (issue #25) that shows what a
 * read dive-computer file would add to the dive. The file itself cannot travel in a URL, so
 * `token` names the entry `profilePick.ts` holds for it.
 */
export interface AddProfileHref {
  /** The route template, checked by typed routes against `src/app/dive/[id]/profile.tsx`. */
  pathname: '/dive/[id]/profile';
  params: { id: string; token: string };
}

export function addProfileHref(id: string, token: string): AddProfileHref {
  return { pathname: '/dive/[id]/profile', params: { id, token } };
}
