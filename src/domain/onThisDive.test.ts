import { offeredFeatures, siteWaysIn, waterFold } from './onThisDive';

describe('offeredFeatures', () => {
  it('offers the site types, then Night and Training, and folds the rest away', () => {
    const { offered, others } = offeredFeatures(['wall', 'wreck', 'cavern'], []);
    expect(offered).toEqual(['wreck', 'wall', 'night', 'training']);
    expect(others).toEqual(['reef', 'pinnacle', 'canyon', 'swim_through', 'muck', 'drift', 'blue_water']);
  });

  it('keeps a held type on offer, and ignores one this build does not know', () => {
    expect(offeredFeatures(null, ['reef', 'cavern']).offered).toEqual(['reef', 'night', 'training']);
  });
});

describe('siteWaysIn', () => {
  it('lists two or more known ways in vocabulary order, else nothing', () => {
    expect(siteWaysIn({ entry: ['boat', 'shore'] })).toEqual(['shore', 'boat']);
    expect(siteWaysIn({ entry: ['boat'] })).toBeNull();
    expect(siteWaysIn({ entry: [] })).toBeNull();
    expect(siteWaysIn(null)).toBeNull();
  });
});

describe('waterFold', () => {
  const oneWay = { waterBody: 'ocean' as const, salinity: null, entry: ['shore' as const] };
  const twoWays = { waterBody: 'ocean' as const, salinity: null, entry: ['shore' as const, 'boat' as const] };

  it('folds a dive that says what the site says', () => {
    expect(waterFold(oneWay, { waterBody: 'ocean', salinity: 'salt', entry: 'shore' })).toEqual({
      waterBody: 'ocean',
      entry: 'shore',
    });
    expect(waterFold(twoWays, { waterBody: 'ocean', salinity: 'salt', entry: null })).toEqual({
      waterBody: 'ocean',
      entry: null,
    });
  });

  it('does not fold once the dive differs, or when there is no site or water body', () => {
    expect(waterFold(oneWay, { waterBody: 'lake', salinity: 'salt', entry: 'shore' })).toBeNull();
    expect(waterFold({ ...oneWay, waterBody: null }, { waterBody: 'ocean', salinity: 'salt', entry: 'shore' })).toBeNull();
    expect(waterFold(null, { waterBody: 'ocean', salinity: 'salt', entry: 'shore' })).toBeNull();
  });
});
