import { FakeSyncServer } from './fakeSyncServer';

/** The fake's suggest functions (#54) answer what supabase/tests/review.sql proves of the real ones. */
describe.each([
  ['site', 'dive_sites', 'suggest_site_edit', 'p_site_id', 'water_body'],
  ['center', 'dive_centers', 'suggest_center_edit', 'p_center_id', 'website'],
] as const)('the fake server, suggestions for a %s', (kind, table, rpc, targetArg, field) => {
  const ID = '01900000-0000-7000-8000-000000000001';
  const PLACE = '01900000-0000-7000-8000-0000000000a1';
  const OLD = '01900000-0000-7000-8000-0000000000a2';
  const REVIEW = '01900000-0000-7000-8000-0000000000a3';

  function server(): FakeSyncServer {
    const fake = new FakeSyncServer();
    fake.seed(table, { id: PLACE, name: 'Public', status: 'active' });
    fake.seed(table, { id: OLD, name: 'Old', status: 'merged', merged_into: PLACE });
    fake.seed(table, { id: REVIEW, name: 'Waiting', status: 'pending', created_by: 'someone-else' });
    return fake;
  }
  const send = (fake: FakeSyncServer, over: Record<string, unknown> = {}) =>
    fake.call(rpc, { p_id: ID, [targetArg]: PLACE, p_fields: { name: 'Better' }, p_note: null, ...over });

  it('files once for one id and answers that id both times', async () => {
    const fake = server();
    expect(await send(fake)).toEqual({ data: { id: ID }, error: null });
    expect(await send(fake)).toEqual({ data: { id: ID }, error: null });
    expect(fake.edits(kind)).toHaveLength(1);
    expect(fake.edits(kind === 'site' ? 'center' : 'site')).toHaveLength(0);
  });

  it('files a suggestion on a merged place on its survivor', async () => {
    const fake = server();
    await send(fake, { [targetArg]: OLD });
    expect(fake.edits(kind)[0]?.target).toBe(PLACE);
  });

  it('refuses a place in review or unknown with 23503', async () => {
    const fake = server();
    for (const id of [REVIEW, '01900000-0000-7000-8000-0000000000ff']) {
      expect((await send(fake, { [targetArg]: id })).error).toMatchObject({ code: '23503' });
    }
    expect(fake.edits(kind)).toHaveLength(0);
  });

  it('refuses a null position with 22023, an unknown field with 42703, and nothing at all with 22023', async () => {
    const fake = server();
    expect((await send(fake, { p_fields: { latitude: null } })).error).toMatchObject({ code: '22023' });
    expect((await send(fake, { p_fields: { status: 'hidden' } })).error).toMatchObject({ code: '42703' });
    expect((await send(fake, { p_fields: {} })).error).toMatchObject({ code: '22023' });
    expect((await send(fake, { p_fields: { [field]: 'x' } })).error).toBeNull();
  });
});

/**
 * **#144's rule, as file 4's `push_changes` applies it:** `never_expires` is
 * `coalesce(incoming.never_expires, false) and incoming.expires_on is null` over the push laid on the held
 * row. A build from before #144 sends no `never_expires`, so the held one stands; a date it sends wins.
 */
describe('the fake server, a card that does not expire (#144)', () => {
  const CARD = '01900000-0000-7000-8000-0000000000c1';
  const held = () => {
    const fake = new FakeSyncServer();
    fake.seed('certifications', { id: CARD, course: 'Advanced Open Water', expires_on: null, never_expires: true });
    return fake;
  };
  const pushed = async (fake: FakeSyncServer, row: Record<string, unknown>) => {
    const { data } = await fake.call('push_changes', { changes: { certifications: [{ id: CARD, ...row }] } });
    return (data as { changes: { certifications: Record<string, unknown>[] } }).changes.certifications[0];
  };

  it('keeps the held flag when a push from before #144 leaves it out', async () => {
    const fake = held();

    const answer = await pushed(fake, { course: 'Advanced Open Water Diver', expires_on: null });

    expect(answer).toMatchObject({ course: 'Advanced Open Water Diver', never_expires: true, expires_on: null });
    expect(fake.row('certifications', CARD)).toMatchObject({ never_expires: true });
  });

  it('drops the held flag when a push carries a date, and keeps the date', async () => {
    const fake = held();

    const answer = await pushed(fake, { expires_on: '2027-07-14' });

    expect(answer).toMatchObject({ never_expires: false, expires_on: '2027-07-14' });
  });

  it('keeps the date over a pushed flag when a push carries both', async () => {
    const fake = new FakeSyncServer();

    const answer = await pushed(fake, { expires_on: '2027-07-14', never_expires: true });

    expect(answer).toMatchObject({ never_expires: false, expires_on: '2027-07-14' });
  });

  it('gives a new card pushed with neither key no flag', async () => {
    const fake = new FakeSyncServer();

    const answer = await pushed(fake, { course: 'Rescue Diver' });

    expect(answer).toMatchObject({ course: 'Rescue Diver', never_expires: false, expires_on: null });
  });
});
