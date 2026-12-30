// How the lists a person reads are written (review.mjs, centre-review.mjs, places.mjs).

/** Quotes and names come from strangers' pages: one line each, and no control character reaches the terminal. */
export const clean = (text) => String(text).replace(/[\s\p{Cc}]+/gu, ' ').trim();

export const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

export const distance = (km) => (km < 0.9995 ? `${Math.round(km * 1000)} m` : `${km < 10 ? km.toFixed(1) : Math.round(km)} km`);
