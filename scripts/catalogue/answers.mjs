// What only the owner can decide about the sources (#236), kept in the research repo's `answers.jsonl`: one
// answer a line, only ever added to, and the last answer to a question counts. The import reads it and never
// writes it.
//
//   same_place  { id, key, answer: yes · no, pin: ours · osm }  is our place `id` OpenStreetMap's `key`? A yes
//               says whose pin is right.
//   one_place   { key, into, answer: yes · no }  are these two of OpenStreetMap's sites one? A yes says which of them
//               stays: `into`.
//   position    { key, answer: here · moved · keep · unknown, lat, lon, url }  where a place whose pin research
//               doubts is: here, where its source has it, or nobody can tell. `moved` puts the pin there too, of a
//               place nobody was found to dive at: it stays what research called it.
//   leave_out   { key, answer: yes · no }  does this place not belong in the catalogue: a centre that closed or has
//               nothing to do with diving, a site that is no dive site but a club, a shop or a building?
//   website     { key, url, answer: yes · no }  is this website the centre's own?
import { UUID, isLatitude, isLongitude, isWebAddress, appendLines, readLines } from './jsonl.mjs';

const OSM_KEY = /^osm:(node|way|relation)\/[0-9]+$/;
const PLACE_KEY = /^(osm:(node|way|relation)\/[0-9]+|site:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;

const YES_NO = ['yes', 'no'];
const QUESTIONS = {
  same_place: {
    map: 'samePlace',
    answers: YES_NO,
    usage: 'same_place <id> <key> yes|no [--pin ours|osm]',
    words: ['id', 'key'],
    about: ({ id, key }) => `${id} ${key}`,
    problem: (row) => {
      if (!UUID.test(row.id ?? '')) return 'id must be our id of the place';
      if (!OSM_KEY.test(row.key ?? '')) return 'key must be an OpenStreetMap element, as in osm:node/1';
      return row.answer === 'yes' && !['ours', 'osm'].includes(row.pin) ? 'pin must say whose pin is right, ours or osm' : null;
    },
  },
  one_place: {
    map: 'onePlace',
    answers: YES_NO,
    usage: 'one_place <key> <into> yes|no',
    words: ['key', 'into'],
    // One question, whichever way round it is asked.
    about: ({ key, into }) => [key, into].sort().join(' '),
    problem: ({ key, into }) => {
      if (!OSM_KEY.test(key ?? '')) return 'key must be an OpenStreetMap element, as in osm:node/1';
      return OSM_KEY.test(into ?? '') && into !== key ? null : 'into must be another OpenStreetMap element';
    },
  },
  position: {
    map: 'position',
    answers: ['here', 'moved', 'keep', 'unknown'],
    usage: 'position <key> here|moved|keep|unknown [--lat N --lon N --url URL]',
    about: ({ key }) => key,
    problem: (row) => {
      if (!PLACE_KEY.test(row.key ?? '')) return 'key must be a place’s research key';
      if (!['here', 'moved'].includes(row.answer)) return null;
      if (!isLatitude(row.lat)) return 'lat must be a latitude in degrees';
      if (!isLongitude(row.lon)) return 'lon must be a longitude in degrees';
      return isWebAddress(row.url) ? null : 'url must be the page that puts it there';
    },
  },
  leave_out: {
    map: 'leaveOut',
    answers: YES_NO,
    usage: 'leave_out <key> yes|no',
    about: ({ key }) => key,
    problem: (row) => (PLACE_KEY.test(row.key ?? '') ? null : 'key must be a place’s research key'),
  },
  website: {
    map: 'website',
    answers: YES_NO,
    usage: 'website <key> yes|no --url URL',
    about: ({ key }) => key,
    problem: (row) => {
      if (!OSM_KEY.test(row.key ?? '')) return 'key must be an OpenStreetMap element, as in osm:node/1';
      return isWebAddress(row.url) ? null : 'url must be the website';
    },
  },
};

const problemOf = (row) => {
  const question = Object.hasOwn(QUESTIONS, row.question ?? '') ? QUESTIONS[row.question] : undefined;
  if (question === undefined) return `question must be one of ${Object.keys(QUESTIONS).join(', ')}`;
  return question.problem(row) ?? (question.answers.includes(row.answer) ? null : `answer must be ${question.answers.join(' or ')}`);
};

/** What `readAnswers` gives before the owner has answered anything. */
export const noAnswers = () => ({ samePlace: new Map(), onePlace: new Map(), position: new Map(), leaveOut: new Map(), website: new Map() });

/** The answers by what they are about: a place's key, for `samePlace` our id and the key, and for `onePlace` both keys. */
export const readAnswers = (file) => {
  const out = noAnswers();
  // Of two answers about one place's pin the later counts, so each has to say when it was given.
  const isTimed = ({ at }) => typeof at === 'string' && !Number.isNaN(Date.parse(at));
  for (const { row } of readLines(file, (one) => problemOf(one) ?? (isTimed(one) ? null : 'at must be when it was answered'))) {
    const { map, about } = QUESTIONS[row.question];
    out[map].set(about(row), row);
  }
  return out;
};

/** Adds one answer with the time it was given. Refuses one `readAnswers` would stop at. */
export const appendAnswer = (file, row, now = new Date()) => {
  const problem = problemOf(row);
  if (problem !== null) throw new Error(problem);
  appendLines(file, [{ at: now.toISOString(), ...row }]);
};

export const USAGE = `usage: node scripts/catalogue/answer.mjs <question> … [--repo DIR] [--write]\n${Object.values(QUESTIONS)
  .map(({ usage }) => `  answer.mjs ${usage}`)
  .join('\n')}`;

const OPTIONS = { '--pin': String, '--url': String, '--lat': Number, '--lon': Number };

/** The answer a command's words give, checked. */
export const answerFrom = (argv) => {
  const words = [];
  const given = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--write') continue;
    if (argv[i] === '--repo') i += 1;
    else if (Object.hasOwn(OPTIONS, argv[i])) {
      given[argv[i].slice(2)] = OPTIONS[argv[i]](argv[i + 1]);
      i += 1;
    } else words.push(argv[i]);
  }
  const [question, ...rest] = words;
  if (!Object.hasOwn(QUESTIONS, question ?? '')) throw new Error(USAGE);
  const names = [...(QUESTIONS[question].words ?? ['key']), 'answer'];
  if (rest.length !== names.length) throw new Error(USAGE);
  const row = { question, ...Object.fromEntries(names.map((name, i) => [name, rest[i]])), ...given };
  const problem = problemOf(row);
  if (problem !== null) throw new Error(`${problem}\n${USAGE}`);
  return row;
};
