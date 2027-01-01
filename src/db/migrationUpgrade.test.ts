import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

import { pullCatalogue, pullChanges } from '../cloud/sync';
import { fakeSupabaseClient, FakeSyncServer, type ProtocolClient } from '../testing/fakeSyncServer';
import * as schema from './schema';

/**
 * A migration run against a device that already holds rows — the case `createTestDb` never
 * meets, because it migrates an empty database. SQLite refuses a NOT NULL `ADD` without a default
 * only on a table that has rows (M2d; 0001's header records it), so #31's JSON-array columns are
 * checked here on a catalogue that is not empty (§6).
 */

const MIGRATIONS = path.join(__dirname, 'migrations');

interface JournalEntry {
  readonly idx: number;
  readonly tag: string;
}

const journal = JSON.parse(fs.readFileSync(path.join(MIGRATIONS, 'meta', '_journal.json'), 'utf8')) as {
  entries: JournalEntry[];
};

const sqlOf = (entry: JournalEntry) => fs.readFileSync(path.join(MIGRATIONS, `${entry.tag}.sql`), 'utf8');

/** Runs one migration the way Drizzle's migrator does: statement by statement, on its breakpoints. */
function apply(sqlite: Database.Database, entry: JournalEntry) {
  for (const statement of sqlOf(entry).split('--> statement-breakpoint')) {
    if (statement.trim() !== '') sqlite.exec(statement);
  }
}

function columnsOf(sqlite: Database.Database, table: string): string[] {
  return (sqlite.prepare(`pragma table_info(${table})`).all() as { name: string }[]).map((column) => column.name);
}

describe('upgrading a device that already holds a catalogue (§6)', () => {
  it('adds #31’s columns to a device that already holds a site and a centre', () => {
    const target = journal.entries.findIndex((entry) => sqlOf(entry).includes('`site_types`'));
    expect(target).toBeGreaterThan(0);

    const sqlite = new Database(':memory:');
    for (const entry of journal.entries.slice(0, target)) apply(sqlite, entry);

    const stamp = '2026-11-17T09:00:00.000Z';
    sqlite.exec(
      `insert into dive_sites (id, name, status, created_at, updated_at, dirty)
         values ('s1', 'Vrak Teti', 'active', '${stamp}', '${stamp}', 0)`,
    );
    sqlite.exec(
      `insert into dive_centers (id, name, status, created_at, updated_at, dirty)
         values ('c1', 'Nautica Vis', 'active', '${stamp}', '${stamp}', 0)`,
    );
    const sitesBefore = columnsOf(sqlite, 'dive_sites');
    const centersBefore = columnsOf(sqlite, 'dive_centers');

    const upgrade = journal.entries[target];
    if (upgrade === undefined) throw new Error('no migration adds site_types');
    expect(() => apply(sqlite, upgrade)).not.toThrow();

    // The new columns are read off the table, before and after, so the expectation below is a
    // statement about exactly what the upgrade added — a column it missed or invented fails it.
    const added = (table: string, before: string[]) => {
      const columns = columnsOf(sqlite, table).filter((column) => !before.includes(column));
      return sqlite.prepare(`select ${columns.join(', ')} from ${table}`).get();
    };

    expect(added('dive_sites', sitesBefore)).toEqual({
      site_types: '[]',
      suitable_for: null,
      alt_names: '[]',
      description: null,
      wreck_name: null,
      wreck_sunk_year: null,
    });
    expect(added('dive_centers', centersBefore)).toEqual({
      address: null,
      phone: null,
      email: null,
      opening_hours: null,
      services: '[]',
      agencies: '[]',
      description: null,
    });
  });
});

describe('upgrading a device whose sites hold one entry each (§6, #31)', () => {
  /**
   * A site's `entry` became a set in place, under its old name (§10): the column was one text
   * value or null, and is now a JSON array, NOT NULL and `'[]'` when nothing is known. A
   * rebuild that copied the old values across as they were would fail on the null and leave a
   * bare `shore` that no reader can take for a set — so each row has to arrive as a set. Asked
   * from both states a device can be in: what `main` holds, and what a build of #31 before this
   * change holds.
   */
  const target = journal.entries.findIndex((entry) => sqlOf(entry).includes('`site_types`'));

  it.each([
    ['before #31', target],
    ['after #31’s first columns', target + 1],
  ])('turns each stored entry into a set, from %s', (_state, upTo) => {
    expect(target).toBeGreaterThan(0);
    const sqlite = new Database(':memory:');
    for (const entry of journal.entries.slice(0, upTo)) apply(sqlite, entry);

    const stamp = '2026-11-17T09:00:00.000Z';
    const insert = sqlite.prepare(
      `insert into dive_sites (id, name, entry, status, created_at, updated_at, dirty)
         values (?, ?, ?, 'active', '${stamp}', '${stamp}', 0)`,
    );
    insert.run('s1', 'Vrak Teti', 'shore');
    insert.run('s2', 'Kamena vrata', null);
    insert.run('s3', 'Kut', '');
    insert.run('s4', 'Stone Gate', '["boat"]');

    for (const entry of journal.entries.slice(upTo)) apply(sqlite, entry);

    expect(sqlite.prepare('select id, name, entry from dive_sites order by id').all()).toEqual([
      { id: 's1', name: 'Vrak Teti', entry: '["shore"]' },
      { id: 's2', name: 'Kamena vrata', entry: '[]' },
      { id: 's3', name: 'Kut', entry: '[]' },
      { id: 's4', name: 'Stone Gate', entry: '["boat"]' },
    ]);
    // And the column is a set's from here on: a row written without one holds `[]`, never null.
    sqlite.exec(
      `insert into dive_sites (id, name, status, created_at, updated_at, dirty)
         values ('s5', 'Nautica', 'active', '${stamp}', '${stamp}', 0)`,
    );
    expect(sqlite.prepare(`select entry from dive_sites where id = 's5'`).get()).toEqual({ entry: '[]' });
    expect(() => sqlite.exec(`update dive_sites set entry = null where id = 's5'`)).toThrow(/NOT NULL/);
  });
});

describe('upgrading a device whose sites have no altitude yet (§6, #31)', () => {
  it('adds a nullable altitude and leaves every stored site as it was', () => {
    const target = journal.entries.findIndex((entry) => sqlOf(entry).includes('`altitude_m`'));
    expect(target).toBeGreaterThan(0);

    const sqlite = new Database(':memory:');
    for (const entry of journal.entries.slice(0, target)) apply(sqlite, entry);
    const stamp = '2026-11-17T09:00:00.000Z';
    sqlite.exec(
      `insert into dive_sites (id, name, max_depth_m, status, created_at, updated_at, dirty)
         values ('s1', 'Vrak Teti', 32, 'active', '${stamp}', '${stamp}', 0)`,
    );

    for (const entry of journal.entries.slice(target)) apply(sqlite, entry);

    // No data step: the new column is null, and the neighbouring depth is untouched.
    expect(sqlite.prepare('select max_depth_m, altitude_m from dive_sites').get()).toEqual({
      max_depth_m: 32,
      altitude_m: null,
    });
  });
});

describe('upgrading a device whose dives have no features or course yet (§6, #63)', () => {
  it('adds an empty features set and a null course, and leaves every stored dive as it was', () => {
    const target = journal.entries.findIndex((entry) => sqlOf(entry).includes('`features`'));
    expect(target).toBeGreaterThan(0);

    const sqlite = new Database(':memory:');
    for (const entry of journal.entries.slice(0, target)) apply(sqlite, entry);
    const stamp = '2026-11-30T09:00:00.000Z';
    sqlite.exec(
      `insert into dives (id, date, status, max_depth_m, created_at, updated_at, dirty)
         values ('d1', '2026-08-16', 'logged', 32, '${stamp}', '${stamp}', 0)`,
    );

    for (const entry of journal.entries.slice(target)) apply(sqlite, entry);

    expect(sqlite.prepare('select max_depth_m, features, course from dives').get()).toEqual({
      max_depth_m: 32,
      features: '[]',
      course: null,
    });
  });
});

describe('upgrading a device whose dives carry their own GPS point (§6, #39)', () => {
  /**
   * A dive's place is its site since #39, and the pair went from `dives` — on the device by
   * `DROP COLUMN`, which SQLite refuses for a column that is indexed or part of a constraint and
   * otherwise rewrites in place. Asked on a device that holds a pinned dive, because an empty
   * table is the one case a migrator never gets wrong.
   */
  it('drops the pair and keeps every dive, its site and its other columns', () => {
    const target = journal.entries.findIndex((entry) => sqlOf(entry).includes('DROP COLUMN `latitude`'));
    expect(target).toBeGreaterThan(0);

    const sqlite = new Database(':memory:');
    for (const entry of journal.entries.slice(0, target)) apply(sqlite, entry);
    const stamp = '2026-11-27T09:00:00.000Z';
    sqlite.exec(
      `insert into dives (id, status, date, site_id, site_name, latitude, longitude, max_depth_m, created_at, updated_at, dirty)
         values ('d1', 'logged', '2026-11-20', 's1', 'Vrak Teti', 43.1, 16.3, 28, '${stamp}', '${stamp}', 1)`,
    );

    for (const entry of journal.entries.slice(target)) apply(sqlite, entry);

    expect(columnsOf(sqlite, 'dives')).not.toContain('latitude');
    expect(columnsOf(sqlite, 'dives')).not.toContain('longitude');
    expect(sqlite.prepare('select id, site_id, site_name, max_depth_m, dirty from dives').get()).toEqual({
      id: 'd1',
      site_id: 's1',
      site_name: 'Vrak Teti',
      max_depth_m: 28,
      dirty: 1,
    });
  });
});

describe('0010: the cylinder presets go (#44)', () => {
  /**
   * Presets were replaced by setups learned from dives, so the table goes. Asked on a device that
   * holds a preset beside a dive: the drop must take the one and leave the other.
   */
  it('drops gear_presets and keeps every dive', () => {
    const target = journal.entries.findIndex((entry) => sqlOf(entry).includes('DROP TABLE `gear_presets`'));
    expect(target).toBeGreaterThan(0);

    const sqlite = new Database(':memory:');
    for (const entry of journal.entries.slice(0, target)) apply(sqlite, entry);
    const stamp = '2026-11-30T09:00:00.000Z';
    sqlite.exec(
      `insert into dives (id, status, date, max_depth_m, created_at, updated_at, dirty)
         values ('d1', 'logged', '2026-11-20', 28, '${stamp}', '${stamp}', 1)`,
    );
    sqlite.exec(
      `insert into gear_presets (id, name, tanks, created_at, updated_at, dirty)
         values ('p1', 'Twin 12s', '[]', '${stamp}', '${stamp}', 0)`,
    );

    for (const entry of journal.entries.slice(target)) apply(sqlite, entry);

    const tables = sqlite.prepare(`select name from sqlite_master where type = 'table'`).all();
    expect(tables).not.toContainEqual({ name: 'gear_presets' });
    expect(sqlite.prepare('select id, max_depth_m from dives').get()).toEqual({ id: 'd1', max_depth_m: 28 });
  });
});

describe('0012: the diver’s own gear arrives (#58)', () => {
  /**
   * A new private synced table, `certifications`' shape: everything nullable but the id, the two
   * stamps and the flag. Asked on a device at 0011 that already holds a dive, because the table
   * has to arrive beside the logbook rather than instead of any of it.
   */
  it('creates gear_items with its columns and keeps every dive', () => {
    const target = journal.entries.findIndex((entry) => sqlOf(entry).includes('CREATE TABLE `gear_items`'));
    expect(target).toBeGreaterThan(0);
    expect(journal.entries[target - 1]?.tag).toBe('0011_dive_features_course');

    const sqlite = new Database(':memory:');
    for (const entry of journal.entries.slice(0, target)) apply(sqlite, entry);
    const stamp = '2026-12-01T09:00:00.000Z';
    sqlite.exec(
      `insert into dives (id, status, date, max_depth_m, created_at, updated_at, dirty)
         values ('d1', 'logged', '2026-11-20', 28, '${stamp}', '${stamp}', 0)`,
    );
    expect(columnsOf(sqlite, 'gear_items')).toEqual([]);

    for (const entry of journal.entries.slice(target)) apply(sqlite, entry);

    expect(columnsOf(sqlite, 'gear_items')).toEqual([
      'id',
      'name',
      'type',
      'retired_at',
      'created_at',
      'updated_at',
      'deleted_at',
      'dirty',
    ]);
    // Only the id, the stamps and the flag are required; an item may carry nothing else.
    sqlite.exec(
      `insert into gear_items (id, created_at, updated_at, dirty) values ('g1', '${stamp}', '${stamp}', 1)`,
    );
    expect(sqlite.prepare('select name, type, retired_at, deleted_at from gear_items').get()).toEqual({
      name: null,
      type: null,
      retired_at: null,
      deleted_at: null,
    });
    expect(sqlite.prepare('select id, max_depth_m from dives').get()).toEqual({ id: 'd1', max_depth_m: 28 });
  });
});

describe('0013: a dive holds gear ids, and the equipment set goes (#58)', () => {
  /**
   * The owner's call: the old `equipment` words are dropped, not converted — a converted torch
   * would be one generic item per type, and renaming it later would rewrite dives that had a
   * different torch. So a dive arrives holding no gear, and `equipment` leaves by `DROP COLUMN`,
   * as #39's pair did. Asked on a device at 0012 that holds a dive with a torch recorded.
   */
  it('gives every stored dive an empty gear list and drops equipment, keeping the dive', () => {
    const target = journal.entries.findIndex((entry) => sqlOf(entry).includes('DROP COLUMN `equipment`'));
    expect(target).toBeGreaterThan(0);
    expect(journal.entries[target - 1]?.tag).toBe('0012_gear_items');

    const sqlite = new Database(':memory:');
    for (const entry of journal.entries.slice(0, target)) apply(sqlite, entry);
    const stamp = '2026-12-01T09:00:00.000Z';
    sqlite.exec(
      `insert into dives (id, status, date, max_depth_m, equipment, created_at, updated_at, dirty)
         values ('d1', 'logged', '2026-11-20', 28, '["torch"]', '${stamp}', '${stamp}', 1)`,
    );

    for (const entry of journal.entries.slice(target)) apply(sqlite, entry);

    expect(columnsOf(sqlite, 'dives')).not.toContain('equipment');
    expect(sqlite.prepare('select id, max_depth_m, gear, dirty from dives').get()).toEqual({
      id: 'd1',
      max_depth_m: 28,
      gear: '[]',
      dirty: 1,
    });
    // And the column is a list's from here on: a dive written without one holds `[]`, never null.
    sqlite.exec(
      `insert into dives (id, status, date, created_at, updated_at, dirty)
         values ('d2', 'logged', '2026-11-21', '${stamp}', '${stamp}', 0)`,
    );
    expect(sqlite.prepare(`select gear from dives where id = 'd2'`).get()).toEqual({ gear: '[]' });
    expect(() => sqlite.exec(`update dives set gear = null where id = 'd2'`)).toThrow(/NOT NULL/);
  });
});

describe('0014: research arrives, and the phone pulls the catalogue again (#91)', () => {
  /**
   * The case an old build makes. After the owner pastes *Applying #91*, a build from before it keeps
   * syncing: it pulls the sites research has written, drops `region_id`, `research`, `notice` and
   * `min_depth_m` (it has no columns for them), ignores `dive_regions`, and moves its watermark past
   * all of it. Upgraded, the next pull is a delta from that watermark and would bring none of it back —
   * and `applyPulledRows` takes a row only when it is newer than the copy here, which these are not.
   * So 0014 forgets the watermark and re-stamps every clean site, and one pull fills what was dropped.
   */
  it('forgets the watermark and re-stamps clean sites, so one pull fills what an old build dropped', async () => {
    const target = journal.entries.findIndex((entry) => entry.tag === '0014_site_research');
    expect(journal.entries[target - 1]?.tag).toBe('0013_dive_gear');

    const sqlite = new Database(':memory:');
    for (const entry of journal.entries.slice(0, target)) apply(sqlite, entry);
    const stamp = '2026-12-02T09:00:00.000Z';
    sqlite.exec(
      `insert into dive_sites (id, name, created_at, updated_at, dirty)
         values ('pulled', 'Kotelna', '${stamp}', '${stamp}', 0), ('mine', 'Lom', '${stamp}', '${stamp}', 1)`,
    );
    // `sync_state`'s one row, as db/syncState.ts writes it.
    sqlite.exec(`insert into sync_state (id, last_pulled_at) values ('sync_state', '2026-12-02T10:00:00.000Z')`);

    for (const entry of journal.entries.slice(target)) apply(sqlite, entry);

    expect(sqlite.prepare('select count(*) as rows from sync_state').get()).toEqual({ rows: 0 });
    // A site this phone still owes keeps its stamp: the push sends it, and the push's answer is the
    // server's whole row, research columns included.
    expect(sqlite.prepare('select id, name, updated_at, dirty from dive_sites order by id').all()).toEqual([
      { id: 'mine', name: 'Lom', updated_at: stamp, dirty: 1 },
      { id: 'pulled', name: 'Kotelna', updated_at: '1970-01-01T00:00:00.000Z', dirty: 0 },
    ]);

    // The pull that follows, against a server holding what research wrote at that same stamp.
    const server = new FakeSyncServer();
    server.seed('dive_regions', { id: 'r1', name: 'Bohemia', countries: ['CZ'], created_at: stamp, updated_at: stamp });
    server.seed('dive_sites', {
      id: 'pulled',
      name: 'Kotelna',
      region_id: 'r1',
      research: 'verified',
      min_depth_m: 4,
      created_at: stamp,
      updated_at: stamp,
    });
    const db = drizzle(sqlite, { schema });
    await pullChanges(db, fakeSupabaseClient(server) as unknown as ProtocolClient);

    expect(sqlite.prepare(`select region_id, research, min_depth_m, updated_at from dive_sites where id = 'pulled'`).get()).toEqual({
      region_id: 'r1',
      research: 'verified',
      min_depth_m: 4,
      updated_at: stamp,
    });
    expect(sqlite.prepare('select id, name from dive_regions').all()).toEqual([{ id: 'r1', name: 'Bohemia' }]);
  });
});

describe('0015: a download can be picked up where it stopped (#76)', () => {
  it('keeps the watermark an installed build left behind, with no position beside it', async () => {
    const target = journal.entries.findIndex((entry) => entry.tag === '0015_pull_position');
    expect(journal.entries[target - 1]?.tag).toBe('0014_site_research');

    const sqlite = new Database(':memory:');
    for (const entry of journal.entries.slice(0, target)) apply(sqlite, entry);
    sqlite.exec(`insert into sync_state (id, last_pulled_at) values ('sync_state', '2026-12-02T10:00:00.000Z')`);
    // 0015 alone: a later migration (0016) forgets the watermark on purpose, which is its own test's.
    const upgrade = journal.entries[target];
    if (upgrade === undefined) throw new Error('no 0015 migration');
    apply(sqlite, upgrade);

    expect(sqlite.prepare('select * from sync_state').all()).toEqual([
      { id: 'sync_state', last_pulled_at: '2026-12-02T10:00:00.000Z', position: null },
    ]);
  });
});

describe('0016: a place says where it came from (#93)', () => {
  it('adds a nullable source to sites and centres that already hold rows', () => {
    const target = journal.entries.findIndex((entry) => entry.tag.startsWith('0016_'));
    expect(target).toBeGreaterThan(0);
    expect(journal.entries[target - 1]?.tag).toBe('0015_pull_position');

    const sqlite = new Database(':memory:');
    for (const entry of journal.entries.slice(0, target)) apply(sqlite, entry);
    const stamp = '2026-12-04T09:00:00.000Z';
    sqlite.exec(
      `insert into dive_sites (id, name, created_at, updated_at, dirty) values ('s1', 'Kotelna', '${stamp}', '${stamp}', 0);
       insert into dive_centers (id, name, created_at, updated_at, dirty) values ('c1', 'Aqua', '${stamp}', '${stamp}', 0)`,
    );
    for (const entry of journal.entries.slice(target)) apply(sqlite, entry);

    expect(sqlite.prepare(`select id, name, source from dive_sites`).all()).toEqual([{ id: 's1', name: 'Kotelna', source: null }]);
    expect(sqlite.prepare(`select id, name, source from dive_centers`).all()).toEqual([{ id: 'c1', name: 'Aqua', source: null }]);
  });

  /**
   * 0014's case again, for a column on both catalogue tables. After the owner pastes *Applying #93*,
   * a build from before it keeps syncing: it pulls the places the backfill stamped, drops `source`
   * (no column for it) and moves its watermark past them. Upgraded, a delta pull would never send
   * them again, and `applyPulledRows` takes a row only when it is newer than the copy here. So 0016
   * forgets both watermarks and their positions (the account's and a guest's, #28 and #76) and
   * re-stamps every clean site and centre, and one pull brings `source` (DESIGN.md §10, #91's entry).
   */
  it('forgets both watermarks and re-stamps clean sites and centres, so one pull brings source', async () => {
    const target = journal.entries.findIndex((entry) => entry.tag.startsWith('0016_'));
    expect(journal.entries[target - 1]?.tag).toBe('0015_pull_position');

    const sqlite = new Database(':memory:');
    for (const entry of journal.entries.slice(0, target)) apply(sqlite, entry);
    const stamp = '2026-12-04T09:00:00.000Z';
    sqlite.exec(
      `insert into dive_sites (id, name, created_at, updated_at, dirty)
         values ('pulled', 'Kotelna', '${stamp}', '${stamp}', 0), ('mine', 'Lom', '${stamp}', '${stamp}', 1);
       insert into dive_centers (id, name, created_at, updated_at, dirty)
         values ('pulled-c', 'Aqua', '${stamp}', '${stamp}', 0), ('mine-c', 'Moje', '${stamp}', '${stamp}', 1)`,
    );
    // Both of `sync_state`'s rows as db/syncState.ts writes them: the account's watermark, and a
    // guest download stopped half way, with its position.
    sqlite.exec(
      `insert into sync_state (id, last_pulled_at, position) values
         ('sync_state', '2026-12-04T10:00:00.000Z', null),
         ('guest_catalogue', '2026-12-04T08:00:00.000Z', 'opaque-position')`,
    );

    for (const entry of journal.entries.slice(target)) apply(sqlite, entry);

    expect(sqlite.prepare('select count(*) as rows from sync_state').get()).toEqual({ rows: 0 });
    // A place this phone still owes keeps its stamp and its flag: the push sends it, and the push's
    // answer is the server's whole row.
    const epoch = '1970-01-01T00:00:00.000Z';
    expect(sqlite.prepare('select id, updated_at, dirty, source from dive_sites order by id').all()).toEqual([
      { id: 'mine', updated_at: stamp, dirty: 1, source: null },
      { id: 'pulled', updated_at: epoch, dirty: 0, source: null },
    ]);
    expect(sqlite.prepare('select id, updated_at, dirty, source from dive_centers order by id').all()).toEqual([
      { id: 'mine-c', updated_at: stamp, dirty: 1, source: null },
      { id: 'pulled-c', updated_at: epoch, dirty: 0, source: null },
    ]);

    // The pull that follows, against a server holding the backfill at that same stamp.
    const server = new FakeSyncServer();
    server.seed('dive_sites', { id: 'pulled', name: 'Kotelna', source: 'osm', created_at: stamp, updated_at: stamp });
    server.seed('dive_centers', { id: 'pulled-c', name: 'Aqua', source: 'osm', created_at: stamp, updated_at: stamp });
    const db = drizzle(sqlite, { schema });
    await pullChanges(db, fakeSupabaseClient(server) as unknown as ProtocolClient);

    expect(sqlite.prepare(`select source, updated_at from dive_sites where id = 'pulled'`).get()).toEqual({
      source: 'osm',
      updated_at: stamp,
    });
    expect(sqlite.prepare(`select source, updated_at from dive_centers where id = 'pulled-c'`).get()).toEqual({
      source: 'osm',
      updated_at: stamp,
    });
  });
});

describe('0017: a place keeps when and why it was rejected (#54)', () => {
  it('adds rejected_at and rejection_note to sites and centres and keeps every place', () => {
    const target = journal.entries.findIndex((entry) => entry.tag.startsWith('0017_'));
    expect(target).toBeGreaterThan(0);
    expect(journal.entries[target - 1]?.tag).toBe('0016_place_source');

    const sqlite = new Database(':memory:');
    for (const entry of journal.entries.slice(0, target)) apply(sqlite, entry);
    const stamp = '2026-12-07T09:00:00.000Z';
    sqlite.exec(
      `insert into dive_sites (id, name, created_at, updated_at, dirty) values ('s1', 'Kotelna', '${stamp}', '${stamp}', 0);
       insert into dive_centers (id, name, created_at, updated_at, dirty) values ('c1', 'Aqua', '${stamp}', '${stamp}', 0);
       insert into sync_state (id, last_pulled_at) values ('sync_state', '${stamp}')`,
    );
    for (const entry of journal.entries.slice(target)) apply(sqlite, entry);

    expect(sqlite.prepare(`select id, name, rejected_at, rejection_note from dive_sites`).all()).toEqual([
      { id: 's1', name: 'Kotelna', rejected_at: null, rejection_note: null },
    ]);
    expect(sqlite.prepare(`select id, name, rejected_at, rejection_note from dive_centers`).all()).toEqual([
      { id: 'c1', name: 'Aqua', rejected_at: null, rejection_note: null },
    ]);
    // Unlike 0014 and 0016 the watermark stays: nothing pulled so far needs pulling again.
    expect(sqlite.prepare('select last_pulled_at from sync_state').all()).toEqual([{ last_pulled_at: stamp }]);
  });
});

describe('0018: suggestions wait on the phone (#54)', () => {
  it('adds the queue and keeps every place', () => {
    const target = journal.entries.findIndex((entry) => entry.tag.startsWith('0018_'));
    expect(target).toBeGreaterThan(0);
    expect(journal.entries[target - 1]?.tag).toBe('0017_review');

    const sqlite = new Database(':memory:');
    for (const entry of journal.entries.slice(0, target)) apply(sqlite, entry);
    const stamp = '2026-12-07T09:00:00.000Z';
    sqlite.exec(
      `insert into dive_sites (id, name, created_at, updated_at, dirty) values ('s1', 'Kotelna', '${stamp}', '${stamp}', 0)`,
    );
    for (const entry of journal.entries.slice(target)) apply(sqlite, entry);

    expect(sqlite.prepare('select id, name from dive_sites').all()).toEqual([{ id: 's1', name: 'Kotelna' }]);
    expect(sqlite.prepare('select * from queued_suggestions').all()).toEqual([]);
    sqlite
      .prepare(`insert into queued_suggestions (id, kind, place_id, fields, note, created_at) values (?, ?, ?, ?, ?, ?)`)
      .run('q1', 'site', 's1', '{}', null, stamp);
    expect(sqlite.prepare('select id, kind, place_id, fields, note from queued_suggestions').all()).toEqual([
      { id: 'q1', kind: 'site', place_id: 's1', fields: '{}', note: null },
    ]);
  });
});

describe('0020: the diver’s own place versions arrive (#55)', () => {
  it('adds place_versions and keeps every row', () => {
    const target = journal.entries.findIndex((entry) => entry.tag.startsWith('0020_'));
    expect(target).toBeGreaterThan(0);
    expect(journal.entries[target - 1]?.tag).toBe('0019_logbook_owner');

    const sqlite = new Database(':memory:');
    for (const entry of journal.entries.slice(0, target)) apply(sqlite, entry);
    const stamp = '2026-12-09T09:00:00.000Z';
    sqlite.exec(
      `insert into dive_sites (id, name, created_at, updated_at, dirty) values ('s1', 'Kotelna', '${stamp}', '${stamp}', 0);
       insert into sync_state (id, last_pulled_at) values ('sync_state', '${stamp}')`,
    );
    expect(columnsOf(sqlite, 'place_versions')).toEqual([]);

    for (const entry of journal.entries.slice(target)) apply(sqlite, entry);

    expect(columnsOf(sqlite, 'place_versions')).toEqual([
      'id',
      'kind',
      'fields',
      'waiting',
      'created_at',
      'updated_at',
      'deleted_at',
      'dirty',
    ]);
    expect(sqlite.prepare('select id, name from dive_sites').all()).toEqual([{ id: 's1', name: 'Kotelna' }]);
    // No watermark reset: a pull from before the server half was pasted brought no versions, and the
    // next one after it brings them all.
    expect(sqlite.prepare('select last_pulled_at from sync_state').all()).toEqual([{ last_pulled_at: stamp }]);
    sqlite.exec(
      `insert into place_versions (id, kind, created_at, updated_at, dirty) values ('s1', 'site', '${stamp}', '${stamp}', 1)`,
    );
    expect(sqlite.prepare('select fields, waiting, deleted_at from place_versions').get()).toEqual({
      fields: '{}',
      waiting: '{}',
      deleted_at: null,
    });
  });
});

describe('0021: reports wait on the phone (#57)', () => {
  it('adds queued_reports and keeps every row', () => {
    const target = journal.entries.findIndex((entry) => entry.tag.startsWith('0021_'));
    expect(target).toBeGreaterThan(0);
    expect(journal.entries[target - 1]?.tag).toBe('0020_place_versions');

    const sqlite = new Database(':memory:');
    for (const entry of journal.entries.slice(0, target)) apply(sqlite, entry);
    const stamp = '2026-12-10T09:00:00.000Z';
    sqlite.exec(
      `insert into dive_sites (id, name, created_at, updated_at, dirty) values ('s1', 'Kotelna', '${stamp}', '${stamp}', 0)`,
    );
    expect(columnsOf(sqlite, 'queued_reports')).toEqual([]);

    for (const entry of journal.entries.slice(target)) apply(sqlite, entry);

    expect(columnsOf(sqlite, 'queued_reports')).toEqual(['id', 'kind', 'place_id', 'reason', 'note', 'created_at']);
    expect(sqlite.prepare('select id, name from dive_sites').all()).toEqual([{ id: 's1', name: 'Kotelna' }]);
    sqlite
      .prepare(`insert into queued_reports (id, kind, place_id, reason, note, created_at) values (?, ?, ?, ?, ?, ?)`)
      .run('r1', 'site', 's1', 'spam', null, stamp);
    expect(sqlite.prepare('select id, kind, place_id, reason, note from queued_reports').all()).toEqual([
      { id: 'r1', kind: 'site', place_id: 's1', reason: 'spam', note: null },
    ]);
  });
});

describe('0022: a card says it does not expire (#144)', () => {
  it('adds never_expires, false on every card already kept, and keeps every row', () => {
    const target = journal.entries.findIndex((entry) => entry.tag.startsWith('0022_'));
    expect(target).toBeGreaterThan(0);
    expect(journal.entries[target - 1]?.tag).toBe('0021_report_queue');

    const sqlite = new Database(':memory:');
    for (const entry of journal.entries.slice(0, target)) apply(sqlite, entry);
    const stamp = '2026-12-14T09:00:00.000Z';
    sqlite.exec(
      `insert into certifications (id, course, expires_on, created_at, updated_at, dirty) values
         ('c1', 'Rescue Diver', null, '${stamp}', '${stamp}', 0),
         ('c2', 'Oxygen Provider', '2027-07-14', '${stamp}', '${stamp}', 1);
       insert into sync_state (id, last_pulled_at) values ('sync_state', '${stamp}')`,
    );

    for (const entry of journal.entries.slice(target)) apply(sqlite, entry);

    // False on both: Ponor cannot tell a card that does not expire from one whose date nobody entered,
    // so it guesses neither, and an empty *Expires* reads *Not set* (the owner's pick 2 A).
    expect(sqlite.prepare('select id, expires_on, never_expires, dirty from certifications order by id').all()).toEqual([
      { id: 'c1', expires_on: null, never_expires: 0, dirty: 0 },
      { id: 'c2', expires_on: '2027-07-14', never_expires: 0, dirty: 1 },
    ]);
    // A watermark from before the paste could have dropped nothing, so it stays.
    expect(sqlite.prepare('select last_pulled_at from sync_state').all()).toEqual([{ last_pulled_at: stamp }]);
  });

  /**
   * §10's rule for a pulled column (#91's entry), narrowed. ponor.app goes out with #144 at the merge and
   * the phone build later, so a diver can mark a card on the web while the phone still runs a build without
   * the column: it pulls the card, drops `never_expires` and moves its watermark past it. Upgraded, a delta
   * pull would never send it again, and the card would read *Not set* until an edit here pushed `false` over
   * the server's `true`. A flag can be true only after *Applying #144*, pasted on or after 2026-12-15, so 0022
   * moves the account's watermark back to that instant (never forward), forgets its position, and stamps the
   * clean cards since then at the epoch, so the server's copies win. Not 0016's whole reset: since #115
   * `sync_state` also says whose logbook this is, and a missing watermark reads as *never downloaded*.
   * **It mends clean cards only.** A card still owed at the upgrade, or saved before the first pull lands,
   * pushes `false` first; that window is accepted (0022's header, DESIGN.md §10).
   */
  it('moves the account’s watermark back to the paste and re-stamps the clean cards since, so one pull brings the flag', async () => {
    const target = journal.entries.findIndex((entry) => entry.tag.startsWith('0022_'));
    const sqlite = new Database(':memory:');
    for (const entry of journal.entries.slice(0, target)) apply(sqlite, entry);
    const OWNER = new FakeSyncServer().uid;
    const before = '2026-12-01T09:00:00.000Z';
    const after = '2026-12-18T09:00:00.000Z';
    sqlite.exec(
      `insert into certifications (id, course, created_at, updated_at, dirty) values
         ('old', 'Open Water', '${before}', '${before}', 0),
         ('marked', 'Advanced Open Water', '${after}', '${after}', 0),
         ('mine', 'Rescue Diver', '${after}', '${after}', 1);
       insert into sync_state (id, last_pulled_at, position, user_id, email) values
         ('sync_state', '2026-12-20T08:00:00.000Z', 'opaque-position', '${OWNER}', 'diver@example.com'),
         ('guest_catalogue', '2026-12-20T07:00:00.000Z', null, null, null)`,
    );

    for (const entry of journal.entries.slice(target)) apply(sqlite, entry);

    expect(sqlite.prepare('select id, last_pulled_at, position, user_id, email from sync_state order by id').all()).toEqual([
      { id: 'guest_catalogue', last_pulled_at: '2026-12-20T07:00:00.000Z', position: null, user_id: null, email: null },
      { id: 'sync_state', last_pulled_at: '2026-12-15T00:00:00.000Z', position: null, user_id: OWNER, email: 'diver@example.com' },
    ]);
    // A card this phone still owes keeps its stamp: the push sends it, and its answer is the server's row.
    expect(sqlite.prepare('select id, updated_at, dirty from certifications order by id').all()).toEqual([
      { id: 'marked', updated_at: '1970-01-01T00:00:00.000Z', dirty: 0 },
      { id: 'mine', updated_at: after, dirty: 1 },
      { id: 'old', updated_at: before, dirty: 0 },
    ]);

    // The pull that follows, against a server holding the card the web marked.
    const server = new FakeSyncServer({ startAt: '2026-12-21T00:00:00.000Z' });
    server.seed('certifications', { id: 'marked', course: 'Advanced Open Water', never_expires: true, created_at: after, updated_at: after });
    const db = drizzle(sqlite, { schema });
    await pullChanges(db, fakeSupabaseClient(server) as unknown as ProtocolClient);

    expect(sqlite.prepare(`select never_expires, updated_at from certifications where id = 'marked'`).get()).toEqual({
      never_expires: 1,
      updated_at: after,
    });
  });
});

describe('0023: a centre lists the sites it goes to (#196)', () => {
  it('adds site_ids, empty on every centre already kept, and keeps every row', () => {
    const target = journal.entries.findIndex((entry) => entry.tag.startsWith('0023_'));
    expect(target).toBeGreaterThan(0);
    const sqlite = new Database(':memory:');
    for (const entry of journal.entries.slice(0, target)) apply(sqlite, entry);
    const stamp = '2026-12-01T09:00:00.000Z';
    sqlite.exec(
      `insert into dive_centers (id, name, status, services, created_at, updated_at, dirty) values
         ('c1', 'Nautica Vis', 'active', '["air"]', '${stamp}', '${stamp}', 0),
         ('c2', 'My own centre', 'private', '[]', '${stamp}', '${stamp}', 1)`,
    );

    for (const entry of journal.entries.slice(target)) apply(sqlite, entry);

    expect(sqlite.prepare('select id, name, services, site_ids, updated_at, dirty from dive_centers order by id').all()).toEqual([
      { id: 'c1', name: 'Nautica Vis', services: '["air"]', site_ids: '[]', updated_at: stamp, dirty: 0 },
      { id: 'c2', name: 'My own centre', services: '[]', site_ids: '[]', updated_at: stamp, dirty: 1 },
    ]);
  });

  /**
   * §10's rule for a pulled column (#91's entry), narrowed as 0022 narrowed it. A build without the column
   * keeps syncing after *Applying #196*: it pulls a centre the import gave a list, drops `site_ids` and moves
   * its watermark past it, and a delta pull would never send that centre again. A list can be filled only
   * after the paste, so 0023 moves the watermark back to it, never forward, forgets any position, and stamps
   * the clean centres since then at the epoch, so the server's copies win. **Both watermarks**, unlike 0022's:
   * the catalogue is what a guest downloads too. No site is touched.
   */
  it('moves both watermarks back to the paste and re-stamps the clean centres since, so one pull brings the lists', async () => {
    const target = journal.entries.findIndex((entry) => entry.tag.startsWith('0023_'));
    expect(target).toBeGreaterThan(0);
    const sqlite = new Database(':memory:');
    for (const entry of journal.entries.slice(0, target)) apply(sqlite, entry);
    const OWNER = new FakeSyncServer().uid;
    const before = '2026-12-20T09:00:00.000Z';
    const after = '2027-01-08T09:00:00.000Z';
    // After 0023's day and before 0024's, which re-stamps sites since its own (#267).
    const between = '2027-01-01T09:00:00.000Z';
    sqlite.exec(
      `insert into dive_centers (id, name, status, created_at, updated_at, dirty) values
         ('old', 'Pulled before', 'active', '${before}', '${before}', 0),
         ('listed', 'Nautica Vis', 'active', '${before}', '${after}', 0),
         ('mine', 'My own centre', 'private', '${after}', '${after}', 1);
       insert into dive_sites (id, name, status, created_at, updated_at, dirty) values
         ('s1', 'Teti', 'active', '${between}', '${between}', 0);
       insert into sync_state (id, last_pulled_at, position, user_id, email) values
         ('sync_state', '2027-01-10T08:00:00.000Z', 'opaque-position', '${OWNER}', 'diver@example.com'),
         ('guest_catalogue', '2027-01-09T07:00:00.000Z', 'another-position', null, null)`,
    );

    for (const entry of journal.entries.slice(target)) apply(sqlite, entry);

    expect(sqlite.prepare('select id, last_pulled_at, position, user_id, email from sync_state order by id').all()).toEqual([
      { id: 'guest_catalogue', last_pulled_at: '2026-12-31T00:00:00.000Z', position: null, user_id: null, email: null },
      { id: 'sync_state', last_pulled_at: '2026-12-31T00:00:00.000Z', position: null, user_id: OWNER, email: 'diver@example.com' },
    ]);
    expect(sqlite.prepare('select id, updated_at, dirty from dive_centers order by id').all()).toEqual([
      { id: 'listed', updated_at: '1970-01-01T00:00:00.000Z', dirty: 0 },
      { id: 'mine', updated_at: after, dirty: 1 },
      { id: 'old', updated_at: before, dirty: 0 },
    ]);
    expect(sqlite.prepare('select updated_at from dive_sites').all()).toEqual([{ updated_at: between }]);

    // The pull that follows, against a server holding the centre the import gave its sites.
    const server = new FakeSyncServer({ startAt: '2027-01-11T00:00:00.000Z' });
    server.seed('dive_centers', { id: 'listed', name: 'Nautica Vis', status: 'active', site_ids: ['s1', 's2'], created_at: before, updated_at: after });
    const db = drizzle(sqlite, { schema });
    await pullChanges(db, fakeSupabaseClient(server) as unknown as ProtocolClient);

    expect(sqlite.prepare(`select site_ids, updated_at from dive_centers where id = 'listed'`).get()).toEqual({
      site_ids: '["s1","s2"]',
      updated_at: after,
    });
  });

  it('leaves a watermark from before the paste, and a phone that never pulled, as they are but for the position', () => {
    const target = journal.entries.findIndex((entry) => entry.tag.startsWith('0023_'));
    expect(target).toBeGreaterThan(0);
    const sqlite = new Database(':memory:');
    for (const entry of journal.entries.slice(0, target)) apply(sqlite, entry);
    sqlite.exec(
      `insert into sync_state (id, last_pulled_at, position) values
         ('sync_state', '2026-12-15T00:00:00.000Z', 'half-way'), ('guest_catalogue', null, null)`,
    );

    for (const entry of journal.entries.slice(target)) apply(sqlite, entry);

    expect(sqlite.prepare('select id, last_pulled_at, position from sync_state order by id').all()).toEqual([
      { id: 'guest_catalogue', last_pulled_at: null, position: null },
      { id: 'sync_state', last_pulled_at: '2026-12-15T00:00:00.000Z', position: null },
    ]);
  });

  /**
   * A download stopped half way keeps the watermark of the last one that finished, or none, and beside it
   * the place to go on from (#76). Going on from there would leave the centres the old build had already
   * stored without their lists, and then move the watermark past them: so the position goes whatever the
   * watermark is, and the download starts over (found in the review of #196's pull request).
   */
  it.each([
    ['an account', 'sync_state', null],
    ['an account', 'sync_state', '2026-12-20T00:00:00.000Z'],
    ['a guest', 'guest_catalogue', null],
    ['a guest', 'guest_catalogue', '2026-12-20T00:00:00.000Z'],
  ] as const)('brings the lists to %s whose download an old build left half way (%s, last finished %s)', async (_who, row, finished) => {
    const target = journal.entries.findIndex((entry) => entry.tag.startsWith('0023_'));
    expect(target).toBeGreaterThan(0);
    const sqlite = new Database(':memory:');
    for (const entry of journal.entries.slice(0, target)) apply(sqlite, entry);
    const server = new FakeSyncServer({ startAt: '2027-01-10T00:00:00.000Z' });
    for (const n of [1, 2, 3]) {
      const at = `2027-01-08T09:00:00.00${n}Z`;
      server.seed('dive_centers', { id: `c${n}`, name: `Centre ${n}`, status: 'active', approved_at: at, site_ids: ['s1'], created_at: at, updated_at: at });
    }
    const client = fakeSupabaseClient(server) as unknown as ProtocolClient;
    // The old build's first page: two centres, stored without the column it does not know, and where to go on.
    const { data } = await client.rpc(row === 'sync_state' ? 'pull_changes' : 'pull_catalogue', {
      last_pulled_at: finished,
      page_size: 2,
      page_after: null,
    });
    const page = data as { next: unknown; changes: { dive_centers: Record<string, string>[] } };
    expect(typeof page.next).toBe('string');
    expect(page.changes.dive_centers).toHaveLength(2);
    for (const held of page.changes.dive_centers) {
      sqlite
        .prepare('insert into dive_centers (id, name, status, created_at, updated_at, dirty) values (?, ?, ?, ?, ?, 0)')
        .run(held.id, held.name, held.status, held.created_at, held.updated_at);
    }
    sqlite.prepare('insert into sync_state (id, last_pulled_at, position) values (?, ?, ?)').run(row, finished, page.next);

    for (const entry of journal.entries.slice(target)) apply(sqlite, entry);
    await (row === 'sync_state' ? pullChanges : pullCatalogue)(drizzle(sqlite, { schema }), client);

    expect(sqlite.prepare('select id, site_ids from dive_centers order by id').all()).toEqual(
      [1, 2, 3].map((n) => ({ id: `c${n}`, site_ids: '["s1"]' })),
    );
  });
});

/**
 * As 0023 for a centre's sites, whose tests say why each part is there: a build without `pictures` pulls a site the
 * loader gave one, drops the column and moves its watermark past it.
 */
describe('0024: a site carries its own pictures (#267)', () => {
  const upTo = () => {
    const target = journal.entries.findIndex((entry) => entry.tag.startsWith('0024_'));
    expect(target).toBeGreaterThan(0);
    const sqlite = new Database(':memory:');
    for (const entry of journal.entries.slice(0, target)) apply(sqlite, entry);
    return { sqlite, upgrade: () => journal.entries.slice(target).forEach((entry) => apply(sqlite, entry)) };
  };
  const before = '2026-12-20T09:00:00.000Z';
  const after = '2027-01-08T09:00:00.000Z';
  const picture = { file: 'teti-1a2b3c.webp', width: 1320, height: 1152, top: 370, licence: 'CC BY 4.0' };

  it('adds pictures, empty on every site already kept, and keeps every row', () => {
    const { sqlite, upgrade } = upTo();
    sqlite.exec(`insert into dive_sites (id, name, status, site_types, created_at, updated_at, dirty) values
      ('s1', 'Teti', 'active', '["wreck"]', '${before}', '${before}', 0), ('s2', 'My own', 'private', '[]', '${before}', '${before}', 1)`);

    upgrade();

    expect(sqlite.prepare('select id, name, site_types, pictures, updated_at, dirty from dive_sites order by id').all()).toEqual([
      { id: 's1', name: 'Teti', site_types: '["wreck"]', pictures: '[]', updated_at: before, dirty: 0 },
      { id: 's2', name: 'My own', site_types: '[]', pictures: '[]', updated_at: before, dirty: 1 },
    ]);
  });

  it('moves both watermarks back to the paste and re-stamps the clean sites since, so one pull brings the pictures', async () => {
    const { sqlite, upgrade } = upTo();
    const OWNER = new FakeSyncServer().uid;
    sqlite.exec(
      `insert into dive_sites (id, name, status, created_at, updated_at, dirty) values
         ('old', 'Pulled before', 'active', '${before}', '${before}', 0),
         ('shown', 'Teti', 'active', '${before}', '${after}', 0),
         ('mine', 'My own', 'private', '${after}', '${after}', 1);
       insert into dive_centers (id, name, status, created_at, updated_at, dirty) values
         ('c1', 'Nautica Vis', 'active', '${after}', '${after}', 0);
       insert into sync_state (id, last_pulled_at, position, user_id, email) values
         ('sync_state', '2027-01-10T08:00:00.000Z', 'opaque-position', '${OWNER}', 'diver@example.com'),
         ('guest_catalogue', null, 'half-way', null, null)`,
    );

    upgrade();

    expect(sqlite.prepare('select id, last_pulled_at, position, user_id from sync_state order by id').all()).toEqual([
      { id: 'guest_catalogue', last_pulled_at: null, position: null, user_id: null },
      { id: 'sync_state', last_pulled_at: '2027-01-02T00:00:00.000Z', position: null, user_id: OWNER },
    ]);
    expect(sqlite.prepare('select id, updated_at from dive_sites order by id').all()).toEqual([
      { id: 'mine', updated_at: after },
      { id: 'old', updated_at: before },
      { id: 'shown', updated_at: '1970-01-01T00:00:00.000Z' },
    ]);
    expect(sqlite.prepare('select updated_at from dive_centers').all()).toEqual([{ updated_at: after }]);

    const server = new FakeSyncServer({ startAt: '2027-01-11T00:00:00.000Z' });
    server.seed('dive_sites', { id: 'shown', name: 'Teti', status: 'active', pictures: [picture], created_at: before, updated_at: after });
    await pullChanges(drizzle(sqlite, { schema }), fakeSupabaseClient(server) as unknown as ProtocolClient);

    expect(sqlite.prepare(`select pictures, updated_at from dive_sites where id = 'shown'`).get()).toEqual({
      pictures: JSON.stringify([picture]),
      updated_at: after,
    });
  });

  it('leaves a watermark from before the paste as it is', () => {
    const { sqlite, upgrade } = upTo();
    sqlite.exec(`insert into sync_state (id, last_pulled_at, position) values ('sync_state', '2026-12-15T00:00:00.000Z', 'half-way')`);

    upgrade();

    expect(sqlite.prepare('select last_pulled_at, position from sync_state').get()).toEqual({ last_pulled_at: '2026-12-15T00:00:00.000Z', position: null });
  });
});
