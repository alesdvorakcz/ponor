// Writes app/theme.css from the app's tokens (src/theme/tokens.js, DESIGN.md §0.2): `npm run theme`.
// The file is committed, and app/theme.test.ts fails when it is not what the tokens give today.
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const { tokens, depthScale } = createRequire(import.meta.url)('../../src/theme/tokens.js');

/** The tokens the website uses. `sheet`, `sheetItem` and `scrim` are the app's sheets, which it has none of. */
const USED = ['bg', 'surface', 'border', 'fg', 'fgMuted', 'action', 'actionFg', 'mapLabel', 'mapLabelFg'];

/** `fgMuted` is `--fg-muted`. */
const property = (token) => `--${token.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;

function properties(scheme, indent) {
  return [
    ...USED.map((token) => `${property(token)}: ${tokens[scheme][token]};`),
    ...depthScale[scheme].map((colour, index) => `--band-${index + 1}: ${colour};`),
  ]
    .map((line) => indent + line)
    .join('\n');
}

export function themeCss() {
  return `/* Written by \`npm run theme\` from src/theme/tokens.js. Change the colours there. */

:root {
  color-scheme: light dark;
${properties('light', '  ')}
}

@media (prefers-color-scheme: dark) {
  :root {
${properties('dark', '    ')}
  }
}

/* The closing band is dark on a light page too. */
.on-dark {
${properties('dark', '  ')}
}
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(new URL('../app/theme.css', import.meta.url), themeCss());
}
