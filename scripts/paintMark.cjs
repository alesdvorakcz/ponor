// @ts-check
/**
 * **`assets/mark.svg` with its colours in** — shared by the builds that draw the mark in colour:
 * the app icons (`scripts/build-icons.mjs`) and the mails' picture (`scripts/renderMailIcon.cjs`).
 *
 * mark.svg's gradient stops are {{depth-N}} placeholders standing in for depthScale.dark[N - 1]
 * (N = 1-based band number, matching the band numbering documented in tokens.js), so tokens.js stays
 * the one source of colour. Fails loudly on a bad placeholder rather than let "{{...}}" reach an
 * icon as a literal, silently-broken paint value.
 */
const { depthScale } = require('../src/theme/tokens.js');

/**
 * @param {string} template the text of `assets/mark.svg`
 * @returns {string}
 */
function paintMark(template) {
  const svg = template.replace(/\{\{depth-(\d+)\}\}/g, (placeholder, band) => {
    const value = depthScale.dark[Number(band) - 1];
    if (value === undefined) {
      throw new Error(`${placeholder} in assets/mark.svg has no matching depthScale.dark token`);
    }
    return value;
  });
  const stray = svg.match(/\{\{[^}]*\}\}/);
  if (stray) throw new Error(`assets/mark.svg has an unresolved placeholder: ${stray[0]}`);
  return svg;
}

module.exports = { paintMark };
