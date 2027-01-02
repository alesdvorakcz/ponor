import type { LookKind, LookPlace } from './worthALookView';

/** The places worth a look on one day. */
export interface Look {
  day: number;
  kinds: LookKind[];
}

export interface Shown extends LookPlace {
  kind: string;
}

/**
 * **The three places after so many presses, and the one that leads with its picture** (#274, board strips 3 and 4, the
 * owner's picks 1 B and 2 A). The browser works it out, so nothing of the app's words may come in here.
 *
 * The three are each kind's next one. Where none of them has a picture, a place that has one takes its own kind's
 * turn: the wrecks', as long as a wreck has any. It is taken from half their list away, which for the list as it is makes
 * it neither what the next press shows nor tomorrow's (a test goes through a year). When two or three have a picture they take turns, from day to day and from press to press.
 */
export function threeAt({ day, kinds }: Look, step: number): { lead: Shown | null; rest: Shown[] } {
  const three = kinds.flatMap(({ title, places }) => {
    const place = places[step % places.length];
    return place === undefined ? [] : [{ ...place, kind: title }];
  });
  if (three.every(({ photo }) => photo === null)) {
    for (const [at, { title, places }] of kinds.entries()) {
      const from = (step + Math.ceil(places.length / 2)) % places.length;
      const other = [...places.slice(from), ...places.slice(0, from)].find(({ photo }) => photo !== null);
      if (other === undefined) continue;
      three[at] = { ...other, kind: title };
      break;
    }
  }
  const pictured = three.filter(({ photo }) => photo !== null);
  const lead = pictured[(day + step) % pictured.length] ?? null;
  return { lead, rest: three.filter((place) => place !== lead) };
}
