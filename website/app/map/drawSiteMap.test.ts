// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest';

import { openMap } from './baseMap.client';
import { drawSiteMap } from './drawSiteMap.client';
import type { Mark, SiteMapData } from './siteMapData';

vi.mock('./baseMap.client', () => ({ openMap: vi.fn() }));
vi.mock('maplibre-gl', () => ({
  Marker: class {
    setLngLat = () => this;
    addTo = () => this;
    setOffset() {}
  },
}));

const mark = (kind: Mark['properties']['kind'], name: string, path: string | null): Mark => ({ type: 'Feature', properties: { kind, name, path }, geometry: { type: 'Point', coordinates: [33.9, 27.8] } });
const DATA: SiteMapData = { center: [33.9, 27.8], reach: [0, 0], marks: { type: 'FeatureCollection', features: [mark('here', 'Here', null), mark('confirmed', 'Near', '/site/near-0000000000a2'), mark('other', 'Other', '/site/other-0000000000a3')] } };

/** #181, pick 13 A. */
it('marks the places near a site with how often somebody has dived there, and never the site’s own mark', async () => {
  const setData = vi.fn();
  const pen = { scale() {}, beginPath() {}, arc() {}, closePath() {}, fill() {}, stroke() {}, fillText() {}, getImageData: () => ({}) };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(pen as never);
  const pictures: string[] = [];
  const layers: { id: string; before: string | undefined }[] = [];
  const map = {
    addSource() {}, addLayer: ({ id }: { id: string }, before?: string) => layers.push({ id, before }), on() {}, project: () => ({ x: 0, y: 0 }),
    hasImage: (name: string) => pictures.includes(name), addImage: (name: string) => pictures.push(name), getSource: () => ({ setData }), setPadding() {}, cameraForBounds: () => undefined, jumpTo() {},
  };
  vi.mocked(openMap).mockImplementation(async (_element, { dress }) => {
    dress(map as never, { ink: '#000', ground: '#fff', quiet: '#888' } as never);
    return map as never;
  });
  const drawn = await drawSiteMap(document.body.appendChild(document.createElement('div')), DATA, { title: 'x', dark: false, covered: () => 0, signal: new AbortController().signal });
  // Under the page's own mark: over it, a neighbour's number reads as this place's.
  expect(layers.find(({ id }) => id === 'places-dived')?.before).toBe('places-here');

  drawn.showDived(({ path }) => (path.endsWith('a2') ? 3 : 0));
  const dived = () => (setData.mock.lastCall![0] as { features: { properties: { name: string; dived?: number } }[] }).features.map(({ properties }) => [properties.name, properties.dived]);
  expect(dived()).toEqual([['Here', undefined], ['Near', 3], ['Other', undefined]]);
  expect(pictures).toEqual(['dived-3']);
  drawn.showDived(() => 0);
  expect(dived()).toEqual([['Here', undefined], ['Near', undefined], ['Other', undefined]]);
});
