export interface Answer {
  status: number;
  headers: Record<string, string>;
  body: string;
}
export interface Page {
  path: string;
  /** What its heading says. */
  title: string;
  /** Whether it gives an address to write to. */
  mail: boolean;
}
export function problems(options: {
  pages: Page[];
  /** Whether a file a page asks for is of the build that was published. */
  isBuilt: (file: string) => boolean;
  ask: (address: string) => Promise<Answer>;
  tries: number;
  pause: number;
}): Promise<string[]>;
