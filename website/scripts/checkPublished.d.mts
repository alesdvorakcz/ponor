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
  /** Whether it is to be kept from search engines. */
  hidden?: boolean;
}
export function problems(options: {
  pages: Page[];
  /** A page, and what the links to follow from it begin with, one after another. */
  trail: { from: Pick<Page, 'path' | 'title'>; links: string[] };
  /** What a page asks for once it stands. */
  files: string[];
  /** Whether a file a page asks for is of the build that was published. */
  isBuilt: (file: string) => boolean;
  ask: (address: string) => Promise<Answer>;
  tries: number;
  pause: number;
}): Promise<string[]>;
