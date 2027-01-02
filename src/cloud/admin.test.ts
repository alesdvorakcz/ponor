import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { SupabaseClient } from '@supabase/supabase-js';

import {
  ADMIN_RPC,
  AdminCallError,
  applyEdit,
  approvePlace,
  closeReport,
  closeResearchNote,
  dismissReview,
  diverWord,
  editPlace,
  fetchDiver,
  fetchDivers,
  fetchPlace,
  fetchQueue,
  fetchResearchNotes,
  fetchReview,
  hidePlace,
  hideReview,
  isAdmin,
  keepName,
  markResearch,
  mergePlace,
  newUsername,
  refusalOf,
  reinstateDiver,
  rejectEdit,
  rejectPlace,
  removeName,
  searchPlaces,
  setDiverNote,
  setTrust,
  setTrustedAfter,
  showReview,
  suspendDiver,
  unhidePlace,
  unmarkResearch,
} from './admin';

/**
 * **The admin's calls (#56).** The client is a stub that answers each call as the script says: the shapes
 * the server returns, and the refusals it raises, are what this file is about.
 */

const ID = '11111111-1111-7111-8111-111111111111';
const OTHER = '22222222-2222-7222-8222-222222222222';
const NOTE_ID = '33333333-3333-7333-8333-333333333333';

type Answer = { data?: unknown; error?: unknown } | 'throw';

function scripted(answers: readonly Answer[] = []) {
  const calls: { rpc: string; args: Record<string, unknown> | undefined }[] = [];
  const client = {
    rpc: async (rpc: string, args?: Record<string, unknown>) => {
      const answer = answers[calls.length];
      calls.push({ rpc, args });
      if (answer === 'throw') throw new Error('Network request failed');
      return { data: answer?.data ?? null, error: answer?.error ?? null };
    },
  } as unknown as SupabaseClient;
  return { client, calls };
}

const refused = (code: string, extra: Record<string, unknown> = {}): Answer => ({
  error: { code, message: 'secret server text', ...extra },
});

describe('refusalOf', () => {
  it.each([
    ['42501', 'notAdmin'],
    ['28000', 'signedOut'],
    ['P0002', 'gone'],
    ['55000', 'changed'],
    ['22023', 'invalid'],
    ['22001', 'invalid'],
    ['42703', 'invalid'],
    ['22P02', 'invalid'],
    ['PGRST301', 'signedOut'],
    ['PGRST302', 'signedOut'],
    ['PGRST303', 'signedOut'],
    ['PGRST202', 'unreachable'],
  ])('maps %s to %s', (code, refusal) => {
    expect(refusalOf({ code })).toBe(refusal);
  });

  it('maps an error with no SQLSTATE to unreachable', () => {
    expect(refusalOf(new Error('Network request failed'))).toBe('unreachable');
    expect(refusalOf(null)).toBe('unreachable');
    expect(refusalOf('boom')).toBe('unreachable');
  });

  it('keeps the refusal of an error that is already an AdminCallError', () => {
    expect(refusalOf(new AdminCallError('admin_x', { code: '42501' }))).toBe('notAdmin');
  });

  it('reads the code before the HTTP status', () => {
    expect(refusalOf({ code: '55000', status: 500 })).toBe('changed');
  });
});

describe('a refused call', () => {
  it('throws AdminCallError carrying the refusal and the cause', async () => {
    const { client } = scripted([refused('P0002')]);
    const error = await approvePlace(client, 'site', ID).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AdminCallError);
    expect((error as AdminCallError).refusal).toBe('gone');
    expect((error as AdminCallError).message).toBe('admin_approve_place: the server refused the call');
    expect((error as AdminCallError).cause).toMatchObject({ code: 'P0002' });
  });

  it('turns a network failure into unreachable', async () => {
    const { client } = scripted(['throw']);
    await expect(fetchQueue(client)).rejects.toMatchObject({ refusal: 'unreachable' });
  });

  it("never puts the server's text in the error", async () => {
    const { client } = scripted([refused('42501')]);
    const error = (await isAdmin(client).catch((e: unknown) => e)) as AdminCallError;
    expect(error.refusal).toBe('notAdmin');
    expect(error.message).not.toContain('secret server text');
  });
});

describe('the calls', () => {
  it("sends the server's kind word", async () => {
    const { client, calls } = scripted();
    await approvePlace(client, 'center', ID);
    expect(calls).toEqual([{ rpc: 'admin_approve_place', args: { p_kind: 'centre', p_id: ID } }]);
    expect(ADMIN_RPC.approve).toBe('admin_approve_place');
  });

  it('answers isAdmin with a boolean', async () => {
    expect(await isAdmin(scripted([{ data: true }]).client)).toBe(true);
    expect(await isAdmin(scripted([{ data: null }]).client)).toBe(false);
  });

  it('returns the number of dives a merge moved', async () => {
    const { client, calls } = scripted([{ data: 7 }]);
    await expect(mergePlace(client, 'site', ID, OTHER)).resolves.toBe(7);
    expect(calls[0]?.args).toEqual({ p_kind: 'site', p_id: ID, p_into: OTHER });
  });

  it('closes a report with its outcome', async () => {
    const { client, calls } = scripted();
    await closeReport(client, ID, 'dismissed');
    expect(calls[0]).toEqual({ rpc: 'admin_close_report', args: { p_id: ID, p_outcome: 'dismissed' } });
  });

  it('parses the suspend counts', async () => {
    const { client } = scripted([{ data: { places: 2, suggestions: 'x' } }]);
    await expect(suspendDiver(client, ID, null)).resolves.toEqual({ places: 2, suggestions: 0, reports: 0 });
  });

  it('parses a ragged queue row', async () => {
    const { client } = scripted([
      {
        data: [
          {
            item: 'suggestion',
            kind: 'centre',
            place_id: ID,
            edit_id: OTHER,
            name: null,
            proposed: 'x',
            current: [1],
            nearby: null,
            created_at: '2026-12-01T10:00:00Z',
            latitude: null,
            longitude: null,
            surprise: 1,
          },
          {
            item: 'place',
            kind: 'site',
            place_id: OTHER,
            name: 'Reef',
            approvals: 3,
            latitude: 49.5,
            longitude: 14.25,
            nearby: [{ id: ID, name: 'Wall', status: 'active', distance_m: 120, latitude: 49.51, longitude: 14.26 }, 7],
            proposed: { depth_max: 20 },
          },
          'junk',
        ],
      },
    ]);
    const queue = await fetchQueue(client);
    expect(queue).toHaveLength(2);
    expect(queue[0]).toMatchObject({
      item: 'suggestion',
      kind: 'center',
      placeId: ID,
      editId: OTHER,
      name: null,
      proposed: null,
      current: null,
      nearby: [],
      position: null,
      approvals: 0,
      createdAt: '2026-12-01T10:00:00Z',
    });
    expect(queue[1]).toMatchObject({
      item: 'place',
      kind: 'site',
      name: 'Reef',
      approvals: 3,
      position: { latitude: 49.5, longitude: 14.25 },
      nearby: [{ id: ID, name: 'Wall', status: 'active', distanceM: 120, position: { latitude: 49.51, longitude: 14.26 } }],
      proposed: { depth_max: 20 },
    });
  });

  it('sends the research page arguments and parses its facets', async () => {
    const { client, calls } = scripted([
      {
        data: {
          total: 2,
          by_kind: { name: 1, position: 1 },
          by_country: [{ country: 'DD', n: 2 }, { country: null, n: 1 }],
          items: [
            { id: ID, kind: 'conflict', note: 'n', researched_at: '2026-12-01T00:00:00Z', site_id: OTHER, name: 'Reef', country: 'DD', latitude: 1, longitude: 2 },
            { id: OTHER, kind: 'bogus', site_id: ID },
          ],
        },
      },
    ]);
    const page = await fetchResearchNotes(client, { kind: 'position', country: null, limit: 50, offset: 100 });
    expect(calls[0]).toEqual({
      rpc: 'admin_research_notes',
      args: { p_kind: 'position', p_country: null, p_limit: 50, p_offset: 100 },
    });
    expect(page.total).toBe(2);
    expect(page.byKind).toEqual({ name: 1, position: 1, conflict: 0, unconfirmed: 0 });
    expect(page.byCountry).toEqual([{ country: 'DD', n: 2 }]);
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({ kind: 'conflict', siteId: OTHER, position: { latitude: 1, longitude: 2 } });
  });

  it('parses a place with no position, no facts and a centre kind', async () => {
    const { client, calls } = scripted([
      { data: { kind: 'centre', id: ID, fields: 'x', status: 'pending', dives: 3, nearby: [{ id: OTHER, name: 'N', status: 'pending', distance_m: 5 }], facts: [{ field: 'depth', value: 5, source: 'a', evidence_check: 'ok', scope: 's', published: 1 }] } },
    ]);
    const place = await fetchPlace(client, 'center', ID);
    expect(calls[0]?.args).toEqual({ p_kind: 'centre', p_id: ID });
    expect(place).toMatchObject({ kind: 'center', id: ID, fields: {}, status: 'pending', dives: 3, mergedInto: null, notes: [], mergedHere: [] });
    expect(place.nearby[0]).toMatchObject({ position: null, distanceM: 5 });
    expect(place.facts).toHaveLength(1);
  });

  it('reads a fact’s source as research stores it: an object with a url and maybe a name', async () => {
    const { client } = scripted([
      {
        data: {
          kind: 'site',
          id: ID,
          facts: [
            { field: 'max_depth_m', value: 38, source: { n: 1, kind: 'article', url: 'https://example.com/a', final_url: 'https://www.example.org/b' }, evidence_check: 'found', scope: 'site', published: true },
            { field: 'name', value: 'X', source: { n: 2, url: 'not a url', name: 'A guide' }, evidence_check: 'unchecked', scope: 'site', published: false },
            { field: 'entry', value: ['boat'], source: 'plain', evidence_check: null, scope: null, published: false },
            { field: 'other', value: 1, source: 7, evidence_check: null, scope: null, published: false },
          ],
        },
      },
    ]);
    const { facts } = await fetchPlace(client, 'site', ID);
    expect(facts.map((fact) => [fact.source, fact.sourceName])).toEqual([
      ['https://www.example.org/b', null],
      ['not a url', 'A guide'],
      ['plain', null],
      [null, null],
    ]);
  });

  it('words a fact’s source by the title or the publisher research gives it', async () => {
    const { client } = scripted([
      {
        data: {
          kind: 'site',
          id: ID,
          facts: [
            { field: 'a', value: 1, source: { n: 1, kind: 'article', url: null, title: 'Wreck guide' }, evidence_check: null, scope: null, published: false },
            { field: 'b', value: 1, source: { n: 2, kind: 'article', publisher: 'A dive club' }, evidence_check: null, scope: null, published: false },
          ],
        },
      },
    ]);
    const { facts } = await fetchPlace(client, 'site', ID);
    expect(facts.map((fact) => fact.sourceName)).toEqual(['Wreck guide', 'A dive club']);
  });

  it('searches with the server arguments and maps hit kinds', async () => {
    const { client, calls } = scripted([
      { data: [{ kind: 'centre', id: ID, name: 'C', status: 'active', country: null, latitude: 1, longitude: 2, dives: 4, creator_email: null, merged_into_name: null }] },
    ]);
    const hits = await searchPlaces(client, { query: 'c', kind: 'center', statuses: ['active'], limit: 20 });
    expect(calls[0]?.args).toEqual({ p_query: 'c', p_kind: 'centre', p_statuses: ['active'], p_limit: 20 });
    expect(hits[0]).toMatchObject({ kind: 'center', dives: 4, position: { latitude: 1, longitude: 2 } });
  });

  it('parses the day a place was added, null when it is absent or not text', async () => {
    const row = { kind: 'site', status: 'active', dives: 0 };
    const { client } = scripted([
      { data: [{ ...row, id: ID, created_at: '2026-12-02T10:00:00.000Z' }, { ...row, id: OTHER }, { ...row, id: NOTE_ID, created_at: 5 }] },
    ]);
    const hits = await searchPlaces(client, { query: null, kind: 'site', statuses: null, limit: 100 });
    expect(hits.map((hit) => hit.createdAt)).toEqual(['2026-12-02T10:00:00.000Z', null, null]);
  });

  /** #147: who the diver is to others, and a word from the list in either. */
  it('parses the username, the name and their stamps, null when absent', async () => {
    const { client } = scripted([
      { data: { user_id: ID, email: 'a@example.com', username: 'ana.marin', name: 'Ana', name_flagged_at: '2026-12-19T09:00:00Z', username_flagged_at: 7 } },
      { data: { user_id: OTHER } },
    ]);
    expect(await fetchDiver(client, ID)).toMatchObject({ username: 'ana.marin', name: 'Ana', nameFlaggedAt: '2026-12-19T09:00:00Z', usernameFlaggedAt: null });
    expect(await fetchDiver(client, OTHER)).toMatchObject({ username: null, name: null, nameFlaggedAt: null, usernameFlaggedAt: null });
  });

  it('parses a name item as the account it is about, with which of the two', async () => {
    const { client } = scripted([
      {
        data: [
          { item: 'name', kind: 'username', place_id: null, edit_id: ID, diver: ID, name: 'kapitan.hook', diver_username: 'kapitan.hook', diver_name: null, flagged: true },
          { item: 'name', kind: 'name', place_id: null, edit_id: null, name: 'x' },
          { item: 'report', kind: 'site', place_id: OTHER, edit_id: ID, diver_username: 'petr_d', diver_name: 'Petr' },
        ],
      },
    ]);
    const items = await fetchQueue(client);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ item: 'name', which: 'username', placeId: ID, diver: ID, diverUsername: 'kapitan.hook', diverName: null });
    expect(items[1]).toMatchObject({ item: 'report', which: null, diverUsername: 'petr_d', diverName: 'Petr' });
  });

  it('parses a review item (#43) with the review as its id and why it waits', async () => {
    const { client } = scripted([{ data: [{ item: 'review', kind: 'centre', place_id: ID, edit_id: OTHER, origin: 'report', reason: 'spam', approvals: 2, flagged: true }] }]);
    expect(await fetchQueue(client)).toEqual([
      expect.objectContaining({ item: 'review', kind: 'center', placeId: ID, editId: OTHER, origin: 'report', reason: 'spam', approvals: 2, flagged: true, which: null }),
    ]);
  });

  it('parses a review as the admin opens it, and answers one without a review as gone', async () => {
    const { client, calls } = scripted([
      {
        data: {
          review: { id: ID, rating: 4, words: 'A wall.', state: 'held' },
          since: '2027-01-02T10:00:00.000Z',
          held_by: 'again',
          place: { kind: 'site', id: OTHER, name: 'Blue', status: null },
          writer: { user_id: OTHER, username: 'ana.m', email: 'ana@example.com', reviews: 7, hidden: 1 },
          reports: [{ id: OTHER, reason: 'other', note: 'x', created_at: '2027-01-02T11:00:00.000Z', username: 'pat.b', email: null }, { reason: 'spam' }, 'odd'],
        },
      },
      { data: { place: {} } },
      { data: { review: { id: ID, rating: 4 }, writer: { username: 'x' } } },
    ]);
    const opened = await fetchReview(client, ID);
    expect(calls).toEqual([{ rpc: 'admin_review', args: { p_id: ID } }]);
    expect(opened.review).toMatchObject({ id: ID, words: 'A wall.', standing: { state: 'held' } });
    expect({ ...opened, review: null }).toEqual({
      review: null,
      since: '2027-01-02T10:00:00.000Z',
      heldBy: 'again',
      place: { name: 'Blue', status: null },
      writer: { userId: OTHER, username: 'ana.m', email: 'ana@example.com', suspendedAt: null, reviews: 7, hidden: 1 },
      reports: [{ id: OTHER, reason: 'other', note: 'x', createdAt: '2027-01-02T11:00:00.000Z', username: 'pat.b', email: null }],
    });
    await expect(fetchReview(client, ID)).rejects.toMatchObject({ refusal: 'gone' });
    expect(await fetchReview(client, ID)).toMatchObject({ writer: null, reports: [], since: null });
  });

  it('parses the reviews a diver wrote, and has none from a server that does not send them', async () => {
    const { client } = scripted([
      { data: { user_id: OTHER, reviews_total: 9, reviews: [{ id: ID, kind: 'centre', place_id: OTHER, place_name: 'Blue', day: '2026-05-20', rating: 4, words: null, state: 'hidden' }, { id: ID }] } },
      { data: { user_id: OTHER } },
    ]);
    const diver = await fetchDiver(client, OTHER);
    expect(diver.reviewsTotal).toBe(9);
    expect(diver.reviews).toEqual([{ placeKind: 'center', id: ID, placeId: OTHER, placeName: 'Blue', day: '2026-05-20', rating: 4, words: null, state: 'hidden' }]);
    expect(await fetchDiver(client, OTHER)).toMatchObject({ reviews: [], reviewsTotal: 0 });
  });

  it('says a diver in one word: the username with its @, else the address', () => {
    expect(diverWord('ana.marin', 'a@example.com')).toBe('@ana.marin');
    expect(diverWord(null, 'a@example.com')).toBe('a@example.com');
    expect(diverWord(null, null)).toBeNull();
  });

  it('parses divers, defaulting what is missing', async () => {
    const { client, calls } = scripted([
      { data: { total: 1, trusted: 2, suspended: 0, threshold: 5, items: [{ user_id: ID, email: 'a@example.com', published: 2, trust: 'always', trusted: true }] } },
      { data: { user_id: OTHER, email: 'b@example.org', trust: 'maybe', suspended_at: '2026-12-01T00:00:00Z', note: 'n' } },
    ]);
    const page = await fetchDivers(client, { filter: 'all', query: null, limit: 50, offset: 0 });
    expect(calls[0]?.args).toEqual({ p_filter: 'all', p_query: null, p_limit: 50, p_offset: 0 });
    expect(page).toMatchObject({ total: 1, trusted: 2, threshold: 5 });
    expect(page.items[0]).toMatchObject({ userId: ID, email: 'a@example.com', published: 2, approved: 0, trust: 'always', trusted: true, suspendedAt: null });
    const diver = await fetchDiver(client, OTHER);
    expect(calls[1]?.args).toEqual({ p_user: OTHER });
    expect(diver).toMatchObject({ trust: null, trusted: false, suspendedAt: '2026-12-01T00:00:00Z', note: 'n' });
  });
});

describe('what a diver added', () => {
  it('parses the places and the suggestions raggedly', async () => {
    const { client } = scripted([
      {
        data: {
          user_id: OTHER,
          places_total: 7,
          places: [
            { kind: 'centre', id: ID, name: 'Blue', status: 'not_added', country: 'HR', dives: 3, created_at: '2026-12-01T10:00:00.000Z', merged_into_name: 'X' },
            { kind: 'site', id: NOTE_ID, status: 'weird', dives: 'many' },
            { name: 'no id' },
            'junk',
          ],
          edits_total: 2,
          edits: [
            { kind: 'centre', id: ID, place_id: OTHER, place_name: 'Blue', place_status: 'active', status: 'open', fields: ['name', 'phone'], created_at: '2026-12-02T00:00:00.000Z' },
            { kind: 'site', id: NOTE_ID, place_id: ID, status: 'unknown', fields: 'nope' },
          ],
        },
      },
    ]);
    const diver = await fetchDiver(client, OTHER);
    expect(diver.placesTotal).toBe(7);
    expect(diver.places).toEqual([
      { kind: 'center', id: ID, name: 'Blue', status: 'notAdded', country: 'HR', dives: 3, createdAt: '2026-12-01T10:00:00.000Z', mergedIntoName: 'X' },
      { kind: 'site', id: NOTE_ID, name: null, status: null, country: null, dives: 0, createdAt: null, mergedIntoName: null },
    ]);
    expect(diver.editsTotal).toBe(2);
    expect(diver.edits).toEqual([
      { placeKind: 'center', id: ID, placeId: OTHER, placeName: 'Blue', placeStatus: 'active', status: 'open', fields: ['name', 'phone'], createdAt: '2026-12-02T00:00:00.000Z' },
      { placeKind: 'site', id: NOTE_ID, placeId: ID, placeName: null, placeStatus: null, status: null, fields: [], createdAt: null },
    ]);
  });

  it('has empty lists and the length for a total when the server sends none', async () => {
    const { client } = scripted([{ data: { user_id: OTHER, places: [{ kind: 'site', id: ID }] } }]);
    const diver = await fetchDiver(client, OTHER);
    expect(diver.places).toHaveLength(1);
    expect(diver.placesTotal).toBe(1);
    expect(diver.edits).toEqual([]);
    expect(diver.editsTotal).toBe(0);
  });
});

describe('every call, by server name and exact arguments', () => {
  const NOTE = '33333333-3333-7333-8333-333333333333';
  const fields = { depth_max: 20 };
  const REPORT = { id: OTHER, reason: 'spam', note: 'n', createdAt: null, username: 'x', email: null };
  type Run = (client: SupabaseClient) => Promise<unknown>;
  const table: [string, Run, string, Record<string, unknown> | undefined][] = [
    ['isAdmin', (c) => isAdmin(c), 'caller_is_admin', undefined],
    ['fetchQueue', (c) => fetchQueue(c), 'admin_queue', undefined],
    ['approvePlace', (c) => approvePlace(c, 'site', ID), 'admin_approve_place', { p_kind: 'site', p_id: ID }],
    ['rejectPlace', (c) => rejectPlace(c, 'center', ID, 'why'), 'admin_reject_place', { p_kind: 'centre', p_id: ID, p_note: 'why' }],
    ['rejectPlace null', (c) => rejectPlace(c, 'site', ID, null), 'admin_reject_place', { p_kind: 'site', p_id: ID, p_note: null }],
    ['mergePlace', (c) => mergePlace(c, 'center', ID, OTHER), 'admin_merge_place', { p_kind: 'centre', p_id: ID, p_into: OTHER }],
    ['applyEdit own', (c) => applyEdit(c, 'site', ID, null), 'admin_apply_place_edit', { p_kind: 'site', p_edit_id: ID, p_fields: null }],
    ['applyEdit changed', (c) => applyEdit(c, 'center', ID, fields), 'admin_apply_place_edit', { p_kind: 'centre', p_edit_id: ID, p_fields: fields }],
    ['rejectEdit', (c) => rejectEdit(c, 'center', ID), 'admin_reject_place_edit', { p_kind: 'centre', p_edit_id: ID }],
    ['editPlace', (c) => editPlace(c, 'site', ID, fields), 'admin_edit_place', { p_kind: 'site', p_id: ID, p_fields: fields, p_close_note: null }],
    ['editPlace closing', (c) => editPlace(c, 'site', ID, fields, NOTE), 'admin_edit_place', { p_kind: 'site', p_id: ID, p_fields: fields, p_close_note: NOTE }],
    ['hidePlace', (c) => hidePlace(c, 'center', ID), 'admin_hide_place', { p_kind: 'centre', p_id: ID, p_close_note: null }],
    ['hidePlace closing', (c) => hidePlace(c, 'site', ID, NOTE), 'admin_hide_place', { p_kind: 'site', p_id: ID, p_close_note: NOTE }],
    ['unhidePlace', (c) => unhidePlace(c, 'center', ID), 'admin_unhide_place', { p_kind: 'centre', p_id: ID }],
    ['suspendDiver', (c) => suspendDiver(c, ID, 'n'), 'admin_suspend_diver', { p_user: ID, p_note: 'n' }],
    ['reinstateDiver', (c) => reinstateDiver(c, ID), 'admin_reinstate_diver', { p_user: ID }],
    ['closeResearchNote', (c) => closeResearchNote(c, NOTE), 'admin_close_review_note', { p_id: NOTE }],
    ['setTrust', (c) => setTrust(c, ID, 'never'), 'admin_set_trust', { p_user: ID, p_trust: 'never' }],
    ['setTrust null', (c) => setTrust(c, ID, null), 'admin_set_trust', { p_user: ID, p_trust: null }],
    ['setDiverNote', (c) => setDiverNote(c, ID, 'hi'), 'admin_set_diver_note', { p_user: ID, p_note: 'hi' }],
    ['setTrustedAfter', (c) => setTrustedAfter(c, 4), 'admin_set_trusted_after', { p_count: 4 }],
    ['markResearch', (c) => markResearch(c, ID), 'admin_mark_research', { p_site: ID }],
    ['unmarkResearch', (c) => unmarkResearch(c, ID), 'admin_unmark_research', { p_site: ID }],
    ['keepName name', (c) => keepName(c, ID, 'name', 'Ana'), 'admin_keep_name', { p_user: ID, p_which: 'name', p_words: 'Ana' }],
    ['keepName username', (c) => keepName(c, ID, 'username', 'ana.m'), 'admin_keep_name', { p_user: ID, p_which: 'username', p_words: 'ana.m' }],
    ['removeName', (c) => removeName(c, ID, 'Ana'), 'admin_remove_name', { p_user: ID, p_words: 'Ana' }],
    ['hideReview', (c) => hideReview(c, ID, { reason: 'why', words: 'words', reports: [] }), 'admin_hide_review', { p_id: ID, p_reason: 'why', p_words: 'words', p_update: null, p_reports: [] }],
    ['hideReview an update', (c) => hideReview(c, ID, { reason: 'why', words: null, update: OTHER, reports: [REPORT] }), 'admin_hide_review', { p_id: ID, p_reason: 'why', p_words: null, p_update: OTHER, p_reports: [{ id: OTHER, reason: 'spam', note: 'n' }] }],
    ['showReview', (c) => showReview(c, ID, null), 'admin_show_review', { p_id: ID, p_words: null, p_update: null }],
    ['showReview an update', (c) => showReview(c, ID, 'words', OTHER), 'admin_show_review', { p_id: ID, p_words: 'words', p_update: OTHER }],
    ['dismissReview', (c) => dismissReview(c, ID, [REPORT], 'words'), 'admin_dismiss_review', { p_id: ID, p_reports: [{ id: OTHER, reason: 'spam', note: 'n' }], p_words: 'words' }],
    ['newUsername', (c) => newUsername(c, ID, 'ana.m'), 'admin_new_username', { p_user: ID, p_words: 'ana.m' }],
  ];

  it.each(table)('%s sends the right function and arguments', async (_name, run, rpc, args) => {
    const { client, calls } = scripted();
    await run(client);
    expect(calls).toEqual([{ rpc, args }]);
  });

  it('names only functions the migration declares', () => {
    // File 13, file 15's three acts on a listed name (#147) and file 20's on a review (#43).
    const sql = ['20260902091200_admin.sql', '20260902091400_names.sql', '20260902091900_review_moderation.sql']
      .map((file) => readFileSync(path.join(__dirname, '../../supabase/migrations', file), 'utf8'))
      .join('\n');
    const declared = new Set([...sql.matchAll(/^create or replace function public\.(\w+)\(/gm)].map((m) => m[1]));
    expect(Object.values(ADMIN_RPC).filter((name) => !declared.has(name))).toEqual([]);
  });
});
