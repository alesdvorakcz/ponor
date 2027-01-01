export type Font = 'name' | 'text' | 'figure';
export interface Look {
  font: Font;
  size: number;
  tight?: number;
}
export const FONTS: Record<Font, { file: string; family: string; weight: number }>;
export function canDraw(words: string): boolean;
export function widthOf(words: string, look: Look): number;
export function linesOf(words: string, look: Look, most: number): string[];
export function fitted(words: string, how: { font: Font; tight?: number; sizes: number[]; rows: number; most: number }): { size: number; lines: string[] };
