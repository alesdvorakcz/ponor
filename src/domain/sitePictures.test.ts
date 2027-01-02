import { originalAt, plainFile, sitePicture } from './sitePictures';

const yongala = {
  file: 'yongala-3f2a1b.webp',
  width: 1320,
  height: 1152,
  top: 370,
  preview: 'UklGRg==',
  kind: 'photo',
  year: 1911,
  author: 'Allan C. Green',
  licence: 'public_domain',
  licence_url: null,
  source: 'https://commons.wikimedia.org/wiki/File:Yongala.jpg',
};

describe('sitePicture (#267)', () => {
  it('reads the first picture as the server writes it', () => {
    expect(sitePicture([yongala, { ...yongala, file: 'second.webp' }])).toEqual({
      file: 'yongala-3f2a1b.webp',
      width: 1320,
      height: 1152,
      top: 370,
      preview: 'UklGRg==',
      kind: 'photo',
      year: 1911,
      author: 'Allan C. Green',
      licence: 'public_domain',
      licenceUrl: null,
      source: 'https://commons.wikimedia.org/wiki/File:Yongala.jpg',
    });
  });

  it('is none for a place without pictures, and for anything that is no list', () => {
    for (const none of [[], null, undefined, 'x', {}, 7]) expect(sitePicture(none)).toBeNull();
  });

  it.each([
    ['no object', 'yongala.webp'],
    ['null', null],
    ['no file', { ...yongala, file: null }],
    ['a file that leads elsewhere', { ...yongala, file: '../secrets.webp' }],
    ['a whole address for a file', { ...yongala, file: 'https://example.com/a.webp' }],
    ['another kind of file', { ...yongala, file: 'yongala.svg' }],
    ['no size', { ...yongala, width: 0 }],
    ['a size that is no number', { ...yongala, height: '1152' }],
    ['nothing but the blurred top', { ...yongala, top: 1152 }],
    ['no licence', { ...yongala, licence: ' ' }],
  ])('passes over a picture with %s and takes the next', (_what, damaged) => {
    expect(sitePicture([damaged, yongala])?.file).toBe('yongala-3f2a1b.webp');
    expect(sitePicture([damaged])).toBeNull();
  });

  it('keeps a picture whose smaller parts are missing or damaged, and says less about it', () => {
    const bare = { file: 'a.webp', width: 10, height: 10, top: 0, licence: 'CC BY-SA 4.0', preview: 'not base64!', year: '1911', author: '', licence_url: 'javascript:alert(1)', source: 'http://example.com' };
    expect(sitePicture([bare])).toEqual({
      file: 'a.webp', width: 10, height: 10, top: 0, preview: null, kind: 'photo', year: null, author: null, licence: 'CC BY-SA 4.0', licenceUrl: null, source: null,
    });
  });

  it('keeps words it does not know as they are', () => {
    expect(sitePicture([{ ...yongala, kind: 'hologram', licence: 'FAL 1.3', licence_url: 'https://artlibre.org/' }])).toMatchObject({
      kind: 'hologram',
      licence: 'FAL 1.3',
      licenceUrl: 'https://artlibre.org/',
    });
  });
});

it('names the file without the blurred top after the one with it', () => {
  expect(plainFile('ss-yongala-2f9d0ddc.webp')).toBe('ss-yongala-2f9d0ddc-plain.webp');
});

it.each([
  ['https://commons.wikimedia.org/wiki/File:Yongala.jpg', 'Wikimedia Commons'],
  ['https://ian.umces.edu/media-library/chandelier-cave-in-palau-1/', 'ian.umces.edu'],
  ['https://www.example.com?a=1', 'example.com'],
  ['https://example.com:8443#x', 'example.com:8443'],
  // Only the real one has its name.
  ['https://commons.wikimedia.org.example.com/wiki/File:A.jpg', 'commons.wikimedia.org.example.com'],
])('calls the original at %s %s', (source, name) => {
  expect(originalAt(source)).toBe(name);
});
