export { default } from '../../../screens/CenterDivesScreen';

/**
 * `/center/[id]/dives` — every dive with one centre (#166), opened from the centre page's *All N
 * dives with them* row. A bare re-export, as `/center/[id]` is: the screen reads its own `id` param.
 *
 * **Nothing under `src/app/` carries a test**, by this repo's convention: expo-router sweeps this
 * tree into the bundle, so a colocated test would ship with the app.
 */
