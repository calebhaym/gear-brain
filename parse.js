// Turns a plain sentence into what the app should do. No AI: just patterns, in order.
//
// parse(text, { today, places, spots }) returns one of:
//   { type: 'put',     item, place, spot, date }          something was put somewhere
//   { type: 'return',  item, place, spot, person, date }  a lent thing came back
//   { type: 'lend',    item, person, date }
//   { type: 'ask',     item }                             where is it / who has it
//   { type: 'browse',  where }                            what's in the garage
//   { type: 'lentTo',  person }   { type: 'lentAll' }
//   { type: 'unknown', item, date }                       could not tell

const PREPS = 'on top of|next to|in front of|in back of|inside of|inside|underneath|under|beneath|below|behind|beside|above|over|between|against|near|by|into|onto|in|on|at';
const ARTICLES = /^(?:(?:the|a|an|my|our|your|some|that|this|these|those|another|both|all|of)\s+)+/i;

// Rooms and vehicles: these become the "room". Containers never do.
const ROOM = /(?:^|\s)(?:garage|kitchen|bedroom|bathroom|basement|attic|hallway|hall|office|living room|dining room|laundry room|family room|guest room|game room|gun room|mud ?room|playroom|room|shed|barn|truck|car|van|suv|jeep|trailer|boat|camper|rv|house|home|cabin|shop|workshop|yard|backyard|porch|deck|patio|den|storage unit|school|work|church|lodge|camp|cellar|loft|driveway|apartment|dorm|garden|greenhouse)$/i;
const SMALL_ROOM = /(?:^|\s)(?:closet|pantry|trunk|locker)$/i;
const CONTAINER = /(?:^|\s)(?:bin|box|boxes|drawer|drawers|shelf|shelves|bag|cabinet|cupboard|tote|toolbox|tool box|tool chest|chest|crate|case|hook|bucket|tray|jar|basket|backpack|safe|rack|bench|workbench|desk|table|counter|bed|dresser|nightstand|wall|pegboard|floor|corner|pocket|purse|wallet|folder|binder|envelope|container|can|tub|cooler|console|glovebox|glove box|glove compartment|couch|sofa|chair|fridge|freezer|vest|jacket|coat|pouch|ladder|stand|dock|tent|sink|stairs|stack|pile|left|right|back|front|top|bottom|side|middle)$/i;
const ROOM_FIRST = /^((?:guest |master |spare )?(?:garage|kitchen|bedroom|bathroom|basement|attic|office|living room|laundry room|shed|barn|truck|car|hallway|trailer|boat|camper)) (.+)$/i;

const RELATIVE = /^(?:mom|mum|mother|dad|father|brother|sister|uncle|aunt|cousin|grandpa|grandma|grandfather|grandmother|papa|nana|friend|buddy|boss|coach|teacher|neighbor|neighbour|roommate|wife|husband|son|daughter|boyfriend|girlfriend|coworker)\b/i;
const NUMBER_WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, couple: 2, few: 3 };
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export function isoDate(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const capital = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');
const squash = (s) => s.replace(/\s+/g, ' ').replace(/^[\s,;:]+|[\s,;:]+$/g, '');
export const placeKey = (s) => squash(String(s || '')).toLowerCase().replace(ARTICLES, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function cleanItem(s) {
  return capital(squash(squash(s).replace(ARTICLES, '')));
}

function cleanPerson(s) {
  let p = squash(s).replace(/\s+(?:for|until|till|so|because|while)\b.*$/i, '').replace(/^(?:my|our|the)\s+/i, '')
    .replace(/^(?:good |best |old )?(?:friend|buddy|neighbou?r|coworker|roommate|teammate)\s+(?=\S)/i, '');
  if (/^(?:him|her|them|he|she|they|someone|somebody|it)$/i.test(p)) p = '';
  return capital(p);
}

// ---- dates ----

function takeDate(text, today) {
  const back = (days) => { const d = new Date(today); d.setDate(d.getDate() - days); return isoDate(d); };
  let date = isoDate(today);
  let rest = text;
  const cut = (re, fn) => {
    const m = rest.match(re);
    if (!m) return false;
    const found = fn(m);
    if (!found) return false;
    date = found;
    rest = squash(rest.slice(0, m.index) + ' ' + rest.slice(m.index + m[0].length));
    return true;
  };
  const part = '(?:\\s+(?:morning|afternoon|evening|night))?';
  // These phrases never belong to an item or a location, so they can sit anywhere.
  if (cut(new RegExp(`\\b(?:yesterday${part}|last night)\\b`, 'i'), () => back(1))) return { date, rest };
  if (cut(/\b(?:about\s+)?(?:a\s+)?(\d{1,3}|an?|one|two|three|four|five|six|seven|eight|nine|ten|couple|few)(?:\s+of)?\s+(day|week|month|year)s?\s+ago\b/i, (m) => {
    const n = NUMBER_WORDS[m[1].toLowerCase()] ?? Number(m[1]);
    return back(n * { day: 1, week: 7, month: 30, year: 365 }[m[2].toLowerCase()]);
  })) return { date, rest };
  // The rest only count at the very start or end.
  const edge = (body, fn) => cut(new RegExp(`^(?:${body})\\b,?`, 'i'), fn) || cut(new RegExp(`\\b(?:${body})$`, 'i'), fn);
  if (edge('earlier today|today|just now|right now|this morning|this afternoon|this evening|tonight', () => back(0))) return { date, rest };
  if (edge('last week', () => back(7))) return { date, rest };
  if (edge('last month', () => back(30))) return { date, rest };
  if (edge('last weekend|(?:over|on) the weekend', () => back((today.getDay() + 1) % 7 || 7))) return { date, rest };
  if (edge(`(?:on\\s+|last\\s+|this\\s+)?(?:${WEEKDAYS.join('|')})${part}`, (m) => {
    const day = WEEKDAYS.findIndex((w) => m[0].toLowerCase().includes(w));
    let ago = (today.getDay() - day + 7) % 7;
    if (!ago && /last/i.test(m[0])) ago = 7;
    return back(ago);
  })) return { date, rest };
  edge(`(?:on\\s+)?(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?`, (m) => {
    const [, mon, num] = m[0].toLowerCase().match(/([a-z]{3})[a-z]*\.?\s+(\d{1,2})/);
    const d = new Date(today.getFullYear(), MONTHS.indexOf(mon), Number(num));
    if (d.getDate() !== Number(num)) return null;
    if (d > today) d.setFullYear(d.getFullYear() - 1);
    return isoDate(d);
  });
  return { date, rest };
}

// ---- locations ----

// "the blue bin in the garage" -> { place: 'Garage', spot: 'Blue bin' }
export function splitLocation(text, prep = 'in', known = {}) {
  const places = known.places || [];
  const spots = known.spots || [];
  const knownPlace = (s) => places.find((p) => placeKey(p) === placeKey(s));

  const pieces = squash(text).replace(/\s+(?:for now|right now|now|currently|again|too|as well|still)$/i, '').split(new RegExp(`\\s*(,)\\s*(?:and\\s+)?|\\s+(${PREPS})\\s+`, 'i')).filter((x) => x !== undefined);
  let segs = [];
  let nextPrep = prep.toLowerCase();
  for (const piece of pieces) {
    if (piece === ',' || new RegExp(`^(?:${PREPS})$`, 'i').test(piece)) { nextPrep = piece === ',' ? 'in' : piece.toLowerCase(); continue; }
    // "drill, in the garage" leaves the "in" stuck to the front of a comma piece
    const lead = piece.match(new RegExp(`^(${PREPS})\\s+(.+)$`, 'i'));
    if (lead) segs.push({ prep: lead[1].toLowerCase(), raw: lead[2] });
    else if (piece.trim()) segs.push({ prep: nextPrep, raw: piece.trim() });
  }

  const isInside = (p) => /^(?:in|into|on|onto|at|to|inside|inside of)$/.test(p);
  const bare = (s) => (/^my (?:room|place)$/i.test(s) ? s : s.replace(ARTICLES, ''));
  const strong = (s) => Boolean(knownPlace(s)) || ROOM.test(bare(s)) || /['’]s$/i.test(s);

  // "back of the truck" and "garage shelf" each hold a spot and a room in one piece
  segs = segs.flatMap((s) => {
    if (knownPlace(s.raw)) return [s];
    const of = s.raw.match(/^(.+?) of (.+)$/i);
    if (of && (strong(of[2]) || SMALL_ROOM.test(of[2]))) return [{ prep: s.prep, raw: of[1] }, { prep: 'in', raw: of[2] }];
    const first = bare(s.raw).match(ROOM_FIRST);
    if (first && isInside(s.prep) && !ROOM.test(first[2])) return [{ prep: 'on', raw: first[2], loose: true }, { prep: 'in', raw: first[1] }];
    return [s];
  });

  const lastWhere = (test) => { for (let i = segs.length - 1; i >= 0; i--) if (test(segs[i])) return i; return -1; };
  let at = lastWhere((s) => isInside(s.prep) && strong(s.raw));
  if (at < 0) at = lastWhere((s) => isInside(s.prep) && SMALL_ROOM.test(bare(s.raw)));
  if (at < 0) at = lastWhere((s) => /^(?:in|into|at|to|inside)$/.test(s.prep) && !CONTAINER.test(bare(s.raw)));

  let place = at < 0 ? '' : capital(bare(segs[at].raw));
  let spot = '';
  segs.forEach((s, i) => {
    if (i === at) return;
    if (!spot) spot = isInside(s.prep) ? bare(s.raw) : `${s.prep} ${s.raw}`;
    else if (s.loose) spot += `, ${s.raw}`;
    else spot += (i - 1 === at ? ', ' : ' ') + `${s.prep} ${s.raw}`;
  });
  spot = capital(squash(spot));

  // Reuse the spelling already on file, and fill in the room for a spot we have seen before.
  place = knownPlace(place) || place;
  const sameSpot = spots.filter((s) => placeKey(s.spot) === placeKey(spot));
  let guessedPlace = false;
  if (spot && sameSpot.length) {
    const rooms = [...new Set(sameSpot.map((s) => s.place).filter(Boolean))];
    if (!place && rooms.length === 1) { place = rooms[0]; guessedPlace = true; }
    spot = (sameSpot.find((s) => placeKey(s.place) === placeKey(place)) || sameSpot[0]).spot;
  }
  return { place, spot, guessedPlace };
}

const soundsLikePlace = (s, known) => {
  const b = squash(s).replace(ARTICLES, '');
  const tail = b.split(new RegExp(`\\s+(?:${PREPS})\\s+`, 'i'))[0];
  if (RELATIVE.test(b)) return false;
  return [b, tail].some((x) => ROOM.test(x) || SMALL_ROOM.test(x) || CONTAINER.test(x)) || (known.places || []).some((p) => placeKey(p) === placeKey(b));
};

// ---- questions ----

function parseQuestion(t, hadMark) {
  const ask = (s) => {
    const item = cleanItem(squash(s).replace(/\s+(?:at|now|again|right now|last|located|kept|stored|to|go|gone|anywhere|before|these days)$/i, ''));
    return item ? { type: 'ask', item } : null;
  };
  let m;
  const loc = `(?:${PREPS})`;

  if (/^(?:what|who|show me|which)\b.*\b(?:lent|loaned|lend|loan|borrowed)(?: out)?$/i.test(t) && !/\bdid (?!i\b)/i.test(t)) return { type: 'lentAll' };
  if (/^who(?:'s| is| has| all has)?(?: got)? (?:any of )?my (?:stuff|things|gear)$/i.test(t)) return { type: 'lentAll' };
  if ((m = t.match(/^what (?:did|have) (?:i|we) (?:lend|lent|loan|loaned|give|given)(?: out)?(?: to)? (.+)$/i))) return { type: 'lentTo', person: cleanPerson(m[1]) };
  if ((m = t.match(/^what (?:does|did|has) (.+?) (?:have|has|borrow|borrowed|got|take)(?: of mine| from me)?$/i)) && !/^(?:i|we)$/i.test(m[1])) return { type: 'lentTo', person: cleanPerson(m[1]) };
  if ((m = t.match(/^who (?:did|do) (?:i|we) (?:lend|loan|give) (.+?)(?: to)?$/i))) return ask(m[1]);
  if ((m = t.match(/^who(?:'s| is| has)?(?: got| has| have| borrowed| took| borrowing| using)* (.+)$/i))) return ask(m[1]);

  if ((m = t.match(new RegExp(`^(?:what(?:'s| is| are| all is| all's|s)?|show me(?: what(?:'s| is))?|list)(?: (?:everything|all|stuff|things|stored|kept))*(?: (?:do|did|have) (?:i|we)(?: (?:have|keep|put|store|stored|got|leave))?)? ${loc} (.+)$`, 'i')))) return { type: 'browse', where: squash(m[1]) };
  if ((m = t.match(/^(?:what|which) (?:\w+ ){1,3}?(?:is|are|did i put|did i leave) (.+?)(?: in| on| at)?$/i))) return ask(m[1]);

  if ((m = t.match(/^where(?:'d| did| do| have| had| would| should)? (?:i|we|you) (?:last )?(?:put|leave|left|store|stored|keep|kept|place|hide|hid|set|stash|move|moved|see|saw|have|find)(?: up| down)? (.+)$/i))) return ask(m[1]);
  if ((m = t.match(/^where(?:'s|'re|s| is| are| was| were| did| does| do| has| have)? (.+?)(?: (?:is|are|was|were|go|goes|went|live|belong|end up|been))?$/i))) return ask(m[1]);

  if ((m = t.match(/^(?:can you |please |help me )*(?:find|look for|search for|search|locate|show me)(?: me)? (.+)$/i))) return ask(m[1]);
  if ((m = t.match(/^(?:i |we )?(?:can't|cant|cannot|can not|couldn't) (?:find|remember where i put) (.+)$/i))) return ask(m[1]);
  if ((m = t.match(/^(?:i |i'm |im |i am )?(?:need|looking for|look for|lost|want) (.+)$/i))) return ask(m[1]);
  if ((m = t.match(/^when did (?:i|we) (?:last )?(?:lend|loan|put|move|leave|give|see)(?: out)? (.+?)(?: (?:to|in|on|at) .+)?$/i))) return ask(m[1]);
  if ((m = t.match(/^(?:have|did) (?:i|we) (?:lent|loaned|lend|loan|put|move|moved|leave|left|get)(?: out)? (.+?)(?: (?:to|in|on|at|back) .+| back| out)?$/i))) return ask(m[1]);
  if ((m = t.match(/^(?:does|did|has) (?!i\b|we\b).+? (?:still have|have|got|return|returned|give back|gave back|given back|bring back|borrow|borrowed|take) (.+?)(?: back)?$/i))) return ask(m[1]);
  if ((m = t.match(/^(?:have you seen|do i have|do i own|did i lose|do we have|have i got) (.+)$/i))) return ask(m[1].replace(/^any\s+/i, ''));
  if ((m = t.match(new RegExp(`^(?:is|are|did i (?:put|leave|lend)) (.+?)(?: ${loc} .+| to .+| lent out| here| home)?$`, 'i')))) return ask(m[1]);
  return hadMark ? ask(t) : null;
}

// ---- statements ----

const I = "(?:(?:i|we)(?:'ve| have| had)?\\s+)?(?:just\\s+|already\\s+|finally\\s+)*";
const ING = { putting: 'put', keeping: 'keep', leaving: 'left', storing: 'store', moving: 'moved', lending: 'lend', loaning: 'loan', giving: 'gave', hiding: 'hid', hanging: 'hung', taking: 'took' };
const NOT_ME = /^(?:i|we|it|he|she|they|that|this|there)$/i;

function parseStatement(t, known) {
  let m;
  const re = (s) => new RegExp(s, 'i');
  const located = (type, item, prep, where, extra = {}) => ({ type, item: cleanItem(item), ...(where ? splitLocation(where, prep, known) : { place: '', spot: '', guessedPlace: false }), ...extra });
  const lend = (item, person) => ({ type: 'lend', item: cleanItem(item), person: cleanPerson(person) });
  const tail = `(?:\\s+(${PREPS}|to)\\s+(.+))?$`;

  // Came back
  if ((m = t.match(re(`^(.+?) (?:returned|gave back|brought back|dropped off|has returned) (.+?)(?: back)?(?: to me)?${tail}`))) && !NOT_ME.test(m[1])) return located('return', m[2], m[3], m[4], { person: cleanPerson(m[1]) });
  if ((m = t.match(re(`^(.+?) (?:gave|brought)(?: me)? (?:back )?(.+?)(?: back)?(?: to me)?${tail}`))) && !NOT_ME.test(m[1])) return located('return', m[2], m[3], m[4], { person: cleanPerson(m[1]) });
  if ((m = t.match(re(`^${I}(?:got|have|took) (.+?) back(?: from (.+?))?${tail}`)))) return located('return', m[1], m[3], m[4], { person: cleanPerson(m[2] || '') });
  if ((m = t.match(re(`^(.+?) (?:is|are|came|was) (?:back|returned)(?: home)?(?: from (.+?))?${tail}`)))) return located('return', m[1], m[3], m[4], { person: cleanPerson(m[2] || '') });

  // Lent out
  if ((m = t.match(re(`^${I}(?:lent|loaned|lended|lend|loan|gave)(?: out)? (.+?)(?: out)? to (.+)$`)))) return lend(m[1], m[2]);
  if ((m = t.match(re(`^${I}let (.+?) (?:borrow|use|take|have) (.+)$`)))) return lend(m[2], m[1]);
  if ((m = t.match(re(`^${I}(?:lent|loaned|gave) (.+?) ((?:my|the|our|a|an|some|his|her|one of) .+)$`)))) return lend(m[2], m[1]);
  if ((m = t.match(/^(.+?) (?:is|are|was|were|got) (?:now |currently )?(?:lent|loaned|on loan|borrowed)(?: out)?(?: (?:to|by|with) (.+))?$/i))) return lend(m[1], m[2] || '');
  if ((m = t.match(/^(.+?) (?:just |has |is )?(?:borrowed|borrowing|took|grabbed) (.+?)(?: from me)?$/i)) && !NOT_ME.test(m[1])) return lend(m[2], m[1]);
  if ((m = t.match(/^(.+?)(?: is| are|'s) (?:now |over |still )?with (.+)$/i))) {
    const who = m[2].replace(/^(?:my|our|the)\s+/i, '');
    if (who === m[2] || RELATIVE.test(who)) return lend(m[1], m[2]);
    return { ...located('put', m[1]), spot: `With ${m[2]}` };
  }
  if ((m = t.match(/^(.+?)(?: still| currently)?(?: has| have|'s got)(?: got)? (.+)$/i)) && !NOT_ME.test(m[1])) {
    if (soundsLikePlace(m[1], known)) return located('put', m[2], 'in', m[1]);
    return lend(m[2], m[1]);
  }

  // Put somewhere
  const moved = t.replace(re(`^(${I}(?:moved|took|brought) .+?) from .+? ((?:in|on)?to )`), '$1 $2');
  if ((m = moved.match(re(`^${I}(?:moved|returned|took|brought|carried)(?: up| down)? (.+?)(?: back| over| out| up| down)* (${PREPS}|to) (.+)$`)))) return located('put', m[1], m[2], m[3]);
  if ((m = t.match(re(`^${I}(?:put|left|stored|placed|set|stuck|hid|hung|stashed|keep|kept|store|dropped|threw|tossed|parked|packed|locked|stowed|have|got)(?: up| down| away)? (.+?)(?: back| away| up| down| out| over)* (${PREPS}) (.+)$`)))) return located('put', m[1], m[2], m[3]);
  if ((m = t.match(re(`^there(?:'s| is| are) (.+?) (${PREPS}) (.+)$`)))) return located('put', m[1], m[2], m[3]);
  if ((m = t.match(re(`^(${PREPS}) (.+?)(?:,? there(?:'s| is| are)|,? i (?:put|have|left)|,| is| are) (.+)$`)))) return located('put', m[3], m[1], m[2]);
  const adverbs = 'now|currently|still|back|stored|located|kept|sitting|hanging|hidden|parked|packed|up|down|out|over|always|all|right|probably|just|put';
  if ((m = t.match(re(`^(.+?)(?:'s| is| are| was| were| goes| go| lives| live| stays| stay| belongs| belong| sits| sit| got moved| moved| went)(?: (?:${adverbs}))* (${PREPS}|to) (.+)$`)))) return located('put', m[1], m[2], m[3]);
  if ((m = t.match(re(`^([^,]+?) (${PREPS.replace('|by|', '|')}) (.+)$`)))) return located('put', m[1], m[2], m[3]);
  if ((m = t.match(/^([^,]+),\s*(.+)$/))) return located('put', m[1], 'in', m[2]);
  return null;
}

// ---- the whole thing ----

export function parse(input, { today = new Date(), places = [], spots = [] } = {}) {
  let t = squash(String(input || '').replace(/[‘’`]/g, "'").replace(/[“”"]/g, ''));
  const hadMark = /\?\s*$/.test(t);
  t = squash(t.replace(/[.!?]+$/, ''));
  for (let before = null; before !== t;) {
    before = t;
    t = t.replace(/^(?:hey|hi|ok|okay|um+|uh+|so|well|alright)[,\s]+/i, '').replace(/^gear brain[,:\s]+/i, '');
  }
  t = t.replace(/^(?:please\s+)?(?:remember|note|save|record|write down|fyi)(?:\s+that)?[,:\s]+/i, '');
  t = t.replace(/^(?:wears|wear's|where s|wheres)\s/i, "where's "); // common dictation slips
  t = t.replace(/^(?:(?:can|could|do) you )?(?:please )?(?:know|tell me|remind me|remember|any idea|show me) (?=where|who|what)/i, '');
  // "I'm putting it", "I'll put it" -> "I put it"
  t = t.replace(/^(?:i'm|im|i am|we're|we are) (?:just )?(putting|keeping|leaving|storing|moving|lending|loaning|giving|hiding|hanging|taking)\b/i, (_, w) => `I ${ING[w.toLowerCase()]}`)
    .replace(/^(?:i'll|i will|i'm going to|i'm gonna|im gonna) (?=put|keep|store|lend|loan|leave|move)/i, 'I ').replace(/^I leave\b/, 'I left').replace(/^I move\b/, 'I moved');
  if (!t) return { type: 'empty' };

  const q = parseQuestion(t, hadMark);
  if (q) return q;

  const { date, rest } = takeDate(t, today);
  if (/\b(?:not|isn't|aren't|wasn't|no longer|never|isnt|arent)\b/i.test(rest)) {
    const before = rest.split(/\s+(?:is|are|was|were)?\s*(?:not|isn't|aren't|wasn't|no longer|never|isnt|arent)\b/i)[0];
    return { type: 'unknown', item: cleanItem(before.split(/\s+(?:is|are|was|were)\s/i)[0]), date, negative: true };
  }
  const s = parseStatement(rest, { places, spots });
  if (s && s.item) return { ...s, date };
  return { type: 'unknown', item: cleanItem(rest), date };
}
