import type { PicturedPlace } from '../drawPictures.mjs';

export const SIZE: { width: number; height: number };
export function pictureOf(place: Omit<PicturedPlace, 'end'>): string | null;
