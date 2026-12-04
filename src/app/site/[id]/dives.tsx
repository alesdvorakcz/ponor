export { default } from '../../../screens/SiteDivesScreen';

/**
 * `/site/[id]/dives` — every dive at one place (#93), opened from the site page's *All N dives
 * here* row. A bare re-export, as `/site/[id]` is: the screen reads its own `id` param.
 *
 * **Nothing under `src/app/` carries a test**, by this repo's convention: expo-router sweeps this
 * tree into the bundle, so a colocated test would ship with the app.
 */
