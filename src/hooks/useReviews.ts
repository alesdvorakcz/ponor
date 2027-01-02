import { useCallback, useEffect, useRef, useState } from 'react';

import {
  fetchBlocks,
  fetchDiverPage,
  fetchPlaceReviews,
  fetchReviewPage,
  type Block,
  type DiverPage,
  type PlaceReviews,
  type Review,
  type ReviewCursor,
} from '../cloud/reviews';
import { useReviewsVersion } from '../cloud/reviewsChanged';
import { cloud } from '../cloud/supabase';
import { useAuthSession } from '../cloud/useAuthSession';
import type { PlaceKind } from '../domain/placePicker';

/**
 * **What the server says about reviews, for the page that asks** (#43). Reviews are other divers' words,
 * so the phone keeps no copy: one its writer takes back must be gone, not read from a phone that has not
 * asked since. `loading` and `failed` say only that; a page with nothing to say about them says nothing.
 *
 * Asked again when a diver is blocked or let back (`reviewsChanged`) and when somebody else signs in, since
 * *Your review* and the blocked ones depend on who asks. What is on the page stays until the answer comes,
 * except over a change of account, whose own review must not stand under another's name.
 */
export type Answer<T> = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; data: T };

interface Held<T> {
  key: string;
  answer: Answer<T>;
}

function useAsked<T>(key: string | null, ask: () => Promise<T>): Answer<T> & { again: () => void } {
  const { session, resolved } = useAuthSession();
  const version = useReviewsVersion();
  const [round, setRound] = useState(0);
  const whose = key === null || !resolved ? null : `${key} ${session?.user.id ?? 'guest'}`;
  const [held, setHeld] = useState<Held<T> | null>(null);
  const askRef = useRef(ask);
  useEffect(() => {
    askRef.current = ask;
  });

  useEffect(() => {
    if (whose === null) return;
    let current = true;
    const set = (answer: Answer<T>) => {
      // A failed second ask leaves what the first one brought.
      if (current) setHeld((before) => (answer.kind === 'failed' && before?.key === whose && before.answer.kind === 'ready' ? before : { key: whose, answer }));
    };
    askRef.current().then(
      (data) => set({ kind: 'ready', data }),
      () => set({ kind: 'failed' }),
    );
    return () => {
      current = false;
    };
  }, [whose, version, round]);

  const again = useCallback(() => {
    setHeld((before) => (before?.answer.kind === 'failed' ? null : before));
    setRound((n) => n + 1);
  }, []);
  return { ...(held !== null && held.key === whose ? held.answer : { kind: 'loading' as const }), again };
}

function client() {
  if (!cloud.configured) throw new Error('no backend in this build');
  return cloud.client;
}

/** A place's averages and its newest reviews; `null` data is a place the server has nothing to say about. */
export function usePlaceReviews(kind: PlaceKind, id: string | undefined, limit?: number) {
  return useAsked<PlaceReviews | null>(id === undefined ? null : `${kind} ${id} ${limit ?? ''}`, async () =>
    fetchPlaceReviews(client(), kind, id ?? '', limit),
  );
}

/** Whom the signed-in diver blocks; nobody for a guest. */
export function useBlocks(signedIn: boolean) {
  return useAsked<Block[]>(signedIn ? 'blocks' : null, async () => fetchBlocks(client()));
}

interface Pages<Row, Head> {
  head: Head | null;
  rows: Row[];
  next: ReviewCursor | null;
}

/**
 * A list that comes in pages: the first at once, the next as the reader nears the end. `more` asks for one
 * at a time; one that fails stops the list there and says so (`stuck`), and `more` tries it again. A block
 * starts the list over.
 */
function usePages<Row extends { id: string }, Head>(
  key: string | null,
  ask: (after: ReviewCursor | null) => Promise<Pages<Row, Head> | null>,
) {
  const first = useAsked<Pages<Row, Head> | null>(key, () => ask(null));
  const start = first.kind === 'ready' ? first.data : null;
  const [added, setAdded] = useState<{ start: Pages<Row, Head>; rows: Row[]; next: ReviewCursor | null; stuck: boolean } | null>(null);
  const mine = added !== null && added.start === start ? added : null;
  const running = useRef<Pages<Row, Head> | null>(null);
  const next = mine === null ? (start?.next ?? null) : mine.next;

  const more = () => {
    if (start === null || next === null || running.current === start) return;
    running.current = start;
    const rows = mine?.rows ?? [];
    void ask(next)
      .then(
        (page) => setAdded({ start, rows: [...rows, ...(page?.rows ?? [])], next: page?.next ?? null, stuck: false }),
        () => setAdded({ start, rows, next, stuck: true }),
      )
      .finally(() => {
        if (running.current === start) running.current = null;
      });
  };

  // A review written between two pages moves the rest down by one, so a row may come twice.
  const seen = new Set<string>();
  const rows = [...(start?.rows ?? []), ...(mine?.rows ?? [])].filter((row) => !seen.has(row.id) && seen.add(row.id));
  return { kind: first.kind, gone: first.kind === 'ready' && start === null, head: start?.head ?? null, rows, more, hasMore: next !== null, stuck: mine?.stuck ?? false, again: first.again };
}

const PAGE = 20;

/** Every review of a place with words, or every one without. */
export function useReviewPages(kind: PlaceKind, id: string | undefined, withWords: boolean | null) {
  return usePages<Review, null>(id === undefined || withWords === null ? null : `${kind} ${id} ${withWords}`, async (after) => {
    const page = await fetchReviewPage(client(), { kind, id: id ?? '', withWords: withWords ?? true, limit: PAGE, after });
    return { head: null, rows: page.reviews, next: page.next };
  });
}

/** The page of whoever wrote `review`. */
export function useDiverPages(review: string | undefined) {
  return usePages<DiverPage['reviews'][number], Omit<DiverPage, 'reviews' | 'next'>>(review === undefined ? null : `diver ${review}`, async (after) => {
    const page = await fetchDiverPage(client(), review ?? '', PAGE, after);
    return page === null ? null : { head: { name: page.name, username: page.username, dives: page.dives, count: page.count }, rows: page.reviews, next: page.next };
  });
}
