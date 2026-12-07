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
