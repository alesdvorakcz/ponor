interface Route {
  id: string;
  pattern: string;
  script?: string | null;
}
export const APP: string[];
export const ROOT: string;
export function keepApp(options: {
  /** Asks Cloudflare's API and gives its result; throws when it refuses. */
  ask: (method: string, path: string, body?: { pattern: string }) => Promise<unknown>;
  back?: boolean;
}): Promise<string[]>;
export type { Route };
