import { type SitePicture } from '../domain/sitePictures';
import { pictureCredit, pictureKind } from './pictureCredit';

const picture = (over: Partial<SitePicture> = {}): SitePicture => ({
  file: 'a.webp', width: 4, height: 4, top: 1, preview: null, kind: 'photo', year: null, author: 'Allan C. Green', licence: 'public_domain', licenceUrl: null, source: null, ...over,
});

describe('pictureCredit (#267)', () => {
  it('is a museum’s label: when, who, under which licence', () => {
    expect(pictureCredit(picture({ year: 1911 }))).toBe('1911 · Allan C. Green · public domain');
    expect(pictureCredit(picture({ licence: 'CC BY-SA 3.0 de' }))).toBe('Allan C. Green · CC BY-SA 3.0 de');
  });

  it('says first when it is not the ship or the place itself', () => {
    expect(pictureCredit(picture({ kind: 'model', year: 2007, author: 'Peripitus', licence: 'CC BY-SA 4.0' }))).toBe('Model of the ship · 2007 · Peripitus · CC BY-SA 4.0');
    for (const kind of ['painting', 'drawing', 'print', 'model', 'replica', 'bell', 'lake', 'area']) expect(pictureKind(picture({ kind }))).toMatch(/^[A-Z][a-z ]+$/);
    for (const kind of ['photo', 'hologram']) expect(pictureKind(picture({ kind }))).toBeNull();
  });

  it('says that nobody knows who made it', () => {
    expect(pictureCredit(picture({ author: null }))).toBe('Unknown author · public domain');
  });
});
