import { ALTITUDE_DIVING_FROM_M, offeredFeatures, siteWaysIn, waterFold } from './onThisDive';

describe('offeredFeatures', () => {
  it('offers the site types, then Night and Training, and folds the rest away', () => {
    const { offered, others } = offeredFeatures(['wall', 'wreck', 'cavern'], []);
    expect(offered).toEqual(['wreck', 'wall', 'night', 'training']);
    expect(others).toEqual(['reef', 'pinnacle', 'canyon', 'swim_through', 'muck', 'drift', 'blue_water']);
  });

  it('keeps a held type on offer, and ignores one this build does not know', () => {
    expect(offeredFeatures(null, ['reef', 'cavern']).offered).toEqual(['reef', 'night', 'training']);
  });

  // A member is the word it holds (#69's rule, as for a place's sets): a synced `wreck ` is the wreck.
  it('reads a held member as the word it holds', () => {
    const { offered, others } = offeredFeatures(null, ['wreck ', ' ', 7 as never]);
    expect(offered).toEqual(['wreck', 'night', 'training']);
    expect(others).not.toContain('wreck');
  });
});

describe('siteWaysIn', () => {
  it('lists two or more known ways in vocabulary order, else nothing', () => {
    expect(siteWaysIn({ entry: ['boat', 'shore'] })).toEqual(['shore', 'boat']);
    expect(siteWaysIn({ entry: ['boat'] })).toBeNull();
    expect(siteWaysIn({ entry: [] })).toBeNull();
    expect(siteWaysIn(null)).toBeNull();
  });

  it('counts only known, distinct ways', () => {
    expect(siteWaysIn({ entry: ['shore', 'pier'] as never })).toBeNull();
    expect(siteWaysIn({ entry: ['shore', 'shore'] as never })).toBeNull();
    expect(siteWaysIn({ entry: ['pier'] as never })).toBeNull();
  });
});

describe('waterFold', () => {
  const oneWay = { waterBody: 'ocean' as const, salinity: null, entry: ['shore' as const] };
  const twoWays = { waterBody: 'ocean' as const, salinity: null, entry: ['shore' as const, 'boat' as const] };

  it('folds a dive that says what the site says', () => {
    expect(waterFold(oneWay, { waterBody: 'ocean', salinity: 'salt', entry: 'shore' })).toEqual({
      waterBody: 'ocean',
      salinity: null,
      entry: 'shore',
    });
    expect(waterFold(twoWays, { waterBody: 'ocean', salinity: 'salt', entry: null })).toEqual({
      waterBody: 'ocean',
      salinity: null,
      entry: null,
    });
  });

  // The row is hidden for the ocean and a new dive is saved salt whatever it holds (`oceanIsSalt`),
  // so a salinity left over from other water does not keep an ocean dive unfolded.
  it('folds an ocean dive whatever salinity it holds', () => {
    expect(waterFold(oneWay, { waterBody: 'ocean', salinity: 'fresh', entry: 'shore' })).toEqual({
      waterBody: 'ocean',
      salinity: null,
      entry: 'shore',
    });
  });

  // A salt lake: the site's salinity is not what a lake says, so the summary says it.
  it('names the salinity only when the site’s differs from what its water says', () => {
    const lake = { waterBody: 'lake' as const, entry: ['shore' as const] };
    expect(waterFold({ ...lake, salinity: 'salt' }, { waterBody: 'lake', salinity: 'salt', entry: 'shore' })).toEqual({
      waterBody: 'lake',
      salinity: 'salt',
      entry: 'shore',
    });
    expect(waterFold({ ...lake, salinity: 'fresh' }, { waterBody: 'lake', salinity: 'fresh', entry: 'shore' })).toEqual({
      waterBody: 'lake',
      salinity: null,
      entry: 'shore',
    });
    expect(waterFold({ ...lake, salinity: null }, { waterBody: 'lake', salinity: 'fresh', entry: 'shore' })).toEqual({
      waterBody: 'lake',
      salinity: null,
      entry: 'shore',
    });
    // Not an ocean: a lake dive whose salinity is not the site's does not fold.
    expect(waterFold({ ...lake, salinity: 'salt' }, { waterBody: 'lake', salinity: 'fresh', entry: 'shore' })).toBeNull();
  });

  it('does not fold once the dive differs, or when there is no site or water body', () => {
    expect(waterFold(oneWay, { waterBody: 'lake', salinity: 'salt', entry: 'shore' })).toBeNull();
    expect(waterFold({ ...oneWay, waterBody: null }, { waterBody: 'ocean', salinity: 'salt', entry: 'shore' })).toBeNull();
    expect(waterFold(null, { waterBody: 'ocean', salinity: 'salt', entry: 'shore' })).toBeNull();
  });

  it('counts the site’s ways the way siteWaysIn does: known and distinct only', () => {
    const dive = { waterBody: 'ocean', salinity: 'salt' };
    const site = (entry: string[]) => ({ ...oneWay, entry: entry as never });
    // One known way besides an unknown token: a one-way (shore) site.
    expect(waterFold(site(['shore', 'pier']), { ...dive, entry: 'shore' })).toEqual({ waterBody: 'ocean', salinity: null, entry: 'shore' });
    expect(waterFold(site(['shore', 'pier']), { ...dive, entry: null })).toBeNull();
    // A repeated word is one way.
    expect(waterFold(site(['shore', 'shore']), { ...dive, entry: 'shore' })).toEqual({ waterBody: 'ocean', salinity: null, entry: 'shore' });
    expect(waterFold(site(['shore', 'shore']), { ...dive, entry: null })).toBeNull();
    // Unknown only: no ways, so the dive's entry must be empty to fold.
    expect(waterFold(site(['pier']), { ...dive, entry: null })).toEqual({ waterBody: 'ocean', salinity: null, entry: null });
    expect(waterFold(site(['pier']), { ...dive, entry: 'shore' })).toBeNull();
  });
});

describe('ALTITUDE_DIVING_FROM_M', () => {
  it('is 300 m, where altitude diving begins', () => {
    expect(ALTITUDE_DIVING_FROM_M).toBe(300);
  });
});
