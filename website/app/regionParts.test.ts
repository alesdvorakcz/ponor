import { describe, expect, it } from 'vitest';

import { inParts } from './regionParts';

/** Every region of the catalogue on 2026-12-31. */
const TODAY = [
  'ABC Islands',
  'Adriatic Sea',
  'Aegean Sea',
  'Alboran Sea',
  'Alpine Lakes',
  'Andaman Sea',
  'Arabian Sea',
  'Atlantic Canada',
  'Australian East Coast',
  'Azores',
  'Balearic Sea',
  'Bali',
  'Baltic Sea',
  'Bay of Biscay',
  'Black Sea',
  'British Inland Waters',
  'Brittany',
  'California and Baja Pacific Coast',
  'Canary Islands',
  'Celtic Sea',
  'Central European Lakes and Quarries',
  'Central German Lakes',
  'Central Mediterranean',
  'Corsica and Sardinia',
  'East African Coast',
  'Eastern Mediterranean',
  'Eastern Tropical Pacific',
  'English Channel',
  'Florida',
  'Graveyard of the Atlantic',
  'Great Barrier Reef and Coral Sea',
  'Great Lakes and St. Lawrence',
  'Greater Antilles',
  'Gulf of Aden',
  'Gulf of California',
  'Gulf of Oman',
  'Gulf of Thailand',
  'Hawaii',
  'Ionian Sea',
  'Izu Peninsula',
  'Java Sea',
  'Lake Constance',
  'Lesser Antilles',
  'Lesser Sunda Islands',
  'Ligurian Sea',
  'Low Countries Lakes',
  'Luzon',
  'Malay Peninsula East Coast',
  'Maluku Islands',
  'Mascarene Islands',
  'Masurian and Lithuanian Lakes',
  'Mecklenburg and Brandenburg Lakes',
  'Melanesia',
  'Mesoamerican Reef',
  'Micronesian Islands',
  'Mindanao',
  'North Sea',
  'Northeastern United States',
  'Northern Scotland',
  'Northwest German Lakes',
  'Pacific Northwest',
  'Palawan and Mindoro Strait',
  'Polynesia',
  'Pomeranian Lakes',
  'Provence and French Riviera',
  'Raja Ampat',
  'Red Sea',
  'Rhineland and Sauerland Lakes',
  'Ryukyu Islands',
  'Sabah',
  'Schleswig-Holstein Lakes',
  'Skagerrak and Kattegat',
  'South American Atlantic',
  'Southern Africa',
  'Southern Australia',
  'Southern French Caves and Springs',
  'Southern German Lakes',
  'Southwestern Caribbean',
  'Sulawesi',
  'Tyrrhenian Sea',
  'Upper Rhine Lakes',
  'Visayas',
  'Western Australia',
  'Zeeland',
];
const region = (name: string, sites = 2) => ({ id: name, name, sites });

describe('the regions by part of the world (#181)', () => {
  it('has a part for each of today’s', () => {
    const parts = inParts(TODAY.map((name) => region(name)));
    expect(parts.map(({ name }) => name)).toEqual([
      'Lakes and quarries of Europe', 'Europe’s Atlantic and northern seas', 'Mediterranean and Black Sea', 'Red Sea, Arabia and Africa', 'Southeast Asia',
      'Japan, Australia and the Pacific', 'Caribbean', 'North and South America',
    ]);
    expect(parts.flatMap(({ regions }) => regions.map(({ name }) => name)).sort()).toEqual([...TODAY].sort());
  });

  it('counts a part’s sites and keeps the order', () => {
    expect(inParts([region('Bali', 5), region('Red Sea', 7), region('Sulawesi', 1)])).toEqual([
      { name: 'Red Sea, Arabia and Africa', sites: 7, regions: [region('Red Sea', 7)] },
      { name: 'Southeast Asia', sites: 6, regions: [region('Bali', 5), region('Sulawesi', 1)] },
    ]);
  });

  it('never loses one it does not know', () => {
    expect(inParts([region('Atlantis'), region('Bali')]).map(({ name, regions }) => [name, regions.length])).toEqual([['Southeast Asia', 1], ['More regions', 1]]);
    expect(inParts([])).toEqual([]);
  });
});
