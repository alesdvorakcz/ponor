/**
 * What people type for a country that is written otherwise in our list, whose names are CLDR's. Only
 * names somebody looks for a dive by: *Bonaire* is in the Caribbean Netherlands.
 */
export const COUNTRY_CALLED: Readonly<Record<string, readonly string[]>> = {
  AE: ['UAE', 'Emirates'],
  BQ: ['Bonaire', 'Saba', 'Sint Eustatius', 'Statia'],
  CI: ['Ivory Coast'],
  CV: ['Cabo Verde'],
  CZ: ['Czech Republic'],
  GB: ['UK', 'Great Britain', 'England', 'Scotland', 'Wales', 'Northern Ireland'],
  MM: ['Burma'],
  NL: ['Holland'],
  PF: ['Tahiti'],
  TL: ['East Timor'],
  TR: ['Turkey'],
  US: ['USA', 'United States of America', 'America'],
};

export const calledOf = (code: string): readonly string[] => COUNTRY_CALLED[code] ?? [];
