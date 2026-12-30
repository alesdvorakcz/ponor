export interface Answer {
  status: number;
  headers: Record<string, string>;
  body: string;
}
export function problems(options: { pages: string[]; mail: string[]; ask: (address: string) => Promise<Answer>; tries: number; pause: number }): Promise<string[]>;
