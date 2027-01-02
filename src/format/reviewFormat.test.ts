import { aReview } from '../components/admin/adminFixtures';
import { setActiveLanguage } from '../i18n';
import { reviewFacts, reviewSignature } from './reviewFormat';

afterEach(() => setActiveLanguage('en'));

describe('reviewFacts', () => {
  it('says what each value is about, and leaves the depth to the card', () => {
    expect(reviewFacts(aReview({ waves: 0, surge: 1, weather: 'sunny' }), 'metric')).toEqual([
      '19 °C', 'visibility high', 'medium current', 'flat sea', 'some surge', 'sunny',
    ]);
  });

  it('gives the measured visibility in place of the judged word, in the reader’s units', () => {
    const review = aReview({ visibilityM: 30, waterTempC: null, current: null });
    expect(reviewFacts(review, 'metric')).toEqual(['visibility 30 m']);
    expect(reviewFacts(review, 'imperial')).toEqual(['visibility 98 ft']);
  });

  it('leaves out a value this build has no words for', () => {
    expect(
      reviewFacts(aReview({ waterTempC: null, visibility: 'superb' as never, current: 7, waves: -1, surge: 1.5, weather: 'hail' as never }), 'metric'),
    ).toEqual([]);
  });

  it('gives a centre’s four ratings and the dives with them', () => {
    const centre = aReview({ maxDepthM: null, waterTempC: null, visibility: null, current: null, boat: 4, safety: 5, divesWith: 1 });
    expect(reviewFacts(centre, 'metric')).toEqual(['boat and gear 4', 'safety 5', 'after 1 dive with them']);
    expect(reviewFacts({ ...centre, divesWith: 0 }, 'metric')).toEqual(['boat and gear 4', 'safety 5', 'no dive logged with them']);
  });

  it('says it in Czech', () => {
    setActiveLanguage('cs');
    expect(reviewFacts(aReview({ divesWith: 5 }), 'metric')).toEqual(['19 °C', 'viditelnost vysoká', 'střední proud', 'po 5 ponorech s nimi']);
  });
});

describe('reviewSignature', () => {
  it('is the name with the username, the username alone, or a diver', () => {
    expect(reviewSignature({ name: 'Ana M.', username: 'ana.m' })).toEqual({ who: 'Ana M.', at: '@ana.m' });
    expect(reviewSignature({ name: null, username: 'ana.m' })).toEqual({ who: '@ana.m', at: null });
    expect(reviewSignature({ name: null, username: null })).toEqual({ who: 'A diver', at: null });
  });
});
