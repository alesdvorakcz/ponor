import { slugOf } from './address';
import type { CatalogueIndex } from './catalogueLists';
import { text } from './text';

/**
 * **Which part of the world a region is in** (#181, the owner's pick 5 B). The database does not keep it,
 * so the website does, by the region's address. A region that is in none of these, one just added or
 * renamed, stands at the end under *More regions* until somebody puts it here.
 */
const PARTS: readonly (readonly [part: string, regions: readonly string[]])[] = [
  [
    'Lakes and quarries of Europe',
    [
      'alpine-lakes', 'british-inland-waters', 'central-european-lakes-and-quarries', 'central-german-lakes', 'lake-constance',
      'low-countries-lakes', 'masurian-and-lithuanian-lakes', 'mecklenburg-and-brandenburg-lakes', 'northwest-german-lakes',
      'pomeranian-lakes', 'rhineland-and-sauerland-lakes', 'schleswig-holstein-lakes', 'southern-french-caves-and-springs',
      'southern-german-lakes', 'upper-rhine-lakes',
    ],
  ],
  [
    'Europe’s Atlantic and northern seas',
    [
      'azores', 'baltic-sea', 'bay-of-biscay', 'brittany', 'canary-islands', 'celtic-sea', 'english-channel', 'north-sea',
      'northern-scotland', 'skagerrak-and-kattegat', 'zeeland',
    ],
  ],
  [
    'Mediterranean and Black Sea',
    [
      'adriatic-sea', 'aegean-sea', 'alboran-sea', 'balearic-sea', 'black-sea', 'central-mediterranean', 'corsica-and-sardinia',
      'eastern-mediterranean', 'ionian-sea', 'ligurian-sea', 'provence-and-french-riviera', 'tyrrhenian-sea',
    ],
  ],
  [
    'Red Sea, Arabia and Africa',
    [
      'arabian-sea', 'east-african-coast', 'gulf-of-aden', 'gulf-of-oman', 'mascarene-islands', 'red-sea', 'southern-africa',
    ],
  ],
  [
    'Southeast Asia',
    [
      'andaman-sea', 'bali', 'gulf-of-thailand', 'java-sea', 'lesser-sunda-islands', 'luzon', 'malay-peninsula-east-coast',
      'maluku-islands', 'mindanao', 'palawan-and-mindoro-strait', 'raja-ampat', 'sabah', 'sulawesi', 'visayas',
    ],
  ],
  [
    'Japan, Australia and the Pacific',
    [
      'australian-east-coast', 'great-barrier-reef-and-coral-sea', 'hawaii', 'izu-peninsula', 'melanesia',
      'micronesian-islands', 'polynesia', 'ryukyu-islands', 'southern-australia', 'western-australia',
    ],
  ],
  [
    'Caribbean',
    [
      'abc-islands', 'greater-antilles', 'lesser-antilles', 'mesoamerican-reef', 'southwestern-caribbean',
    ],
  ],
  [
    'North and South America',
    [
      'atlantic-canada', 'california-and-baja-pacific-coast', 'eastern-tropical-pacific', 'florida',
      'graveyard-of-the-atlantic', 'great-lakes-and-st-lawrence', 'gulf-of-california', 'northeastern-united-states',
      'pacific-northwest', 'south-american-atlantic',
    ],
  ],
];

type Region = CatalogueIndex['regions'][number];

export interface Part {
  name: string;
  sites: number;
  regions: Region[];
}

const inPart = new Map(PARTS.flatMap(([part, regions]) => regions.map((region) => [region, part] as const)));

/** The regions by part of the world, each part's in the order they came in: by name. A part without any is left out. */
export function inParts(regions: readonly Region[]): Part[] {
  return [...PARTS.map(([part]) => part), text.moreRegions].flatMap((name) => {
    const its = regions.filter((region) => (inPart.get(slugOf(region.name)) ?? text.moreRegions) === name);
    return its.length === 0 ? [] : [{ name, sites: its.reduce((sum, region) => sum + region.sites, 0), regions: its }];
  });
}
