import { setTextSize } from './textSize';

/**
 * **Every test starts at the ordinary text size** (#200). React Native's own Jest mock says the text is
 * twice as large, which nothing asked about until a row stacked at a large one. A test about a large size
 * sets it (`setTextSize`), and the next one is ordinary again.
 */
setTextSize(1);
beforeEach(() => setTextSize(1));
