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
/** What is wrong with the app at `/app`, once the website has the root. */
export function appProblems(options: { nothing: string; ask: (address: string) => Promise<Answer>; tries: number; pause: number }): Promise<string[]>;
export function problems(options: {
  pages: Page[];
  /** A page, and what the links to follow from it begin with, one after another. */
  trail: { from: Pick<Page, 'path' | 'title'>; links: string[] };
  /** Files that no page of these names. */
  files: string[];
  /** What the website says at an address nobody has. */
  nothing: string;
  /** Whether a file a page asks for is of the build that was published. */
  isBuilt: (file: string) => boolean;
  ask: (address: string) => Promise<Answer>;
  tries: number;
  pause: number;
}): Promise<string[]>;
