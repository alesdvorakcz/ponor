import { ADDED_GROUPS, addedGroups, addedPlaces, type AddedGroup } from './addedPlaces';
import { type DiveCenter, type DiveSite } from './types';

const when = '2026-08-16T00:00:00.000Z';
const row = (id: string, name: string | null) => ({
  id, name, country: 'HR', latitude: 43.06, longitude: 16.1, description: null, source: null, rejectedAt: null, rejectionNote: null,
  createdBy: 'me', status: 'active', mergedInto: null, createdAt: when, updatedAt: when, deletedAt: null, dirty: false,
});
const site = (id: string, name: string | null, over: Partial<DiveSite> = {}) => ({ ...row(id, name), altNames: [], regionId: null, ...over }) as unknown as DiveSite;
const centre = (id: string, name: string | null, over: Partial<DiveCenter> = {}) => ({ ...row(id, name), ...over }) as unknown as DiveCenter;

const ME = { signedIn: true, userId: 'me' };
const GUEST = { signedIn: false, userId: null };
const NO_REGIONS = new Map<string, string>();
const read = (groups: readonly AddedGroup[]) => groups.map((group) => [group.state, ...group.places.map((one) => one.place.name)]);

describe('what the diver added', () => {
  it('is theirs, whatever became of it, and nobody else’s', () => {
    const added = addedPlaces(
      [site('a', 'Mine'), site('b', 'Theirs', { createdBy: 'other' }), site('c', 'Imported', { createdBy: null }), site('d', 'Kept', { status: 'private' })],
      [centre('e', 'My centre', { status: 'pending' }), centre('f', 'Their centre', { createdBy: 'other' })],
      ME,
    );
    expect(added.map((one) => [one.kind, one.place.id, one.state])).toEqual([['site', 'a', 'public'], ['site', 'd', 'onlyYours'], ['center', 'e', 'inReview']]);
  });

  it('is for a guest what this phone made, which nobody has been sent yet', () => {
    const made = { createdBy: null, dirty: true, status: 'private' } as const;
    const added = addedPlaces([site('a', 'Mine', made), site('b', 'Downloaded', { createdBy: null })], [centre('c', 'My centre', made)], GUEST);
    expect(added.map((one) => [one.place.id, one.state])).toEqual([['a', 'onlyYours'], ['c', 'onlyYours']]);
  });

  it('says whether each could be shown to anybody: a position that is a point on the earth', () => {
    const added = addedPlaces([site('a', 'Placed'), site('b', 'Nowhere', { latitude: null, longitude: null }), site('c', 'Off the earth', { latitude: 200 })], [], ME);
    expect(added.map((one) => one.hasPosition)).toEqual([true, false, false]);
  });
});

describe('the groups', () => {
  const added = addedPlaces(
    [
      site('1', 'Teti'),
      site('2', 'Kamena', { status: 'private' }),
      site('3', 'Borovica', { status: 'pending' }),
      site('4', 'Bóje', { status: 'private', rejectedAt: when }),
      site('5', 'Žraločí zeď', { status: 'private' }),
    ],
    [centre('6', 'Lastovo Divers', { status: 'private' }), centre('7', 'Aquanaut')],
    ME,
  );

  it('stand with what only the diver sees first and what is public last, sites and centres along one alphabet', () => {
    expect([...ADDED_GROUPS]).toEqual(['onlyYours', 'inReview', 'notAdded', 'public']);
    expect(read(addedGroups(added, '', NO_REGIONS))).toEqual([
      ['onlyYours', 'Kamena', 'Lastovo Divers', 'Žraločí zeď'],
      ['inReview', 'Borovica'],
      ['notAdded', 'Bóje'],
      ['public', 'Aquanaut', 'Teti'],
    ]);
  });

  it('leave out the ones with nothing in them', () => {
    expect(read(addedGroups(added, 'ZED', NO_REGIONS))).toEqual([['onlyYours', 'Žraločí zeď']]);
    expect(addedGroups(added, 'nowhere', NO_REGIONS)).toEqual([]);
    expect(addedGroups([], '', NO_REGIONS)).toEqual([]);
  });

  it('find a site by another name it goes by and by its region, as the list of sites does', () => {
    const known = addedPlaces([site('1', 'Teti', { altNames: ['Vassilios'] as never }), site('2', 'Kamena', { regionId: 'r' })], [centre('3', 'Dalmatia Divers')], ME);
    expect(read(addedGroups(known, 'vassil', NO_REGIONS))).toEqual([['public', 'Teti']]);
    expect(read(addedGroups(known, 'dalm', new Map([['r', 'dalmatia']])))).toEqual([['public', 'Dalmatia Divers', 'Kamena']]);
  });

  it('keep a place without a name', () => {
    expect(read(addedGroups(addedPlaces([site('1', null)], [], ME), '', NO_REGIONS))).toEqual([['public', null]]);
  });
});
