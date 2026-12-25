// The pictures. Rooms and furniture are picked from the words people use, so nothing needs setting up.

const INK = '#17191b';
const Y = '#ffd100';
const R = '#c4281d';
const G = '#c3c9c7';
const W = '#ffffff';
const WOOD = '#c58b4e';
const BLUE = '#3f7fb5';

/** Only ever called with the fixed drawings in this file, never with anything typed. */
function svg(box, body, className = 'art') {
  const t = document.createElement('template');
  t.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" class="${className}" aria-hidden="true" focusable="false"><g fill="none" stroke="${INK}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round">${body}</g></svg>`;
  return t.content.firstChild;
}

const house = (inside, wall = W) => `<path d="M14 46 80 10l66 36" fill="${R}"/><path d="M24 44h112v50H24z" fill="${wall}"/>${inside}`;
const wheel = (x, y = 82, r = 11) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${INK}"/><circle cx="${x}" cy="${y}" r="4" fill="${G}"/>`;

const ROOMS = [
  [/truck|pickup/i, `<path d="M8 50h70v30H8z" fill="${R}"/><path d="M78 28h32l18 24h22v28H78z" fill="${R}"/><path d="M86 35h20l12 17H86z" fill="${W}"/>${wheel(38)}${wheel(122)}`],
  [/trailer|camper|\brv\b/i, `<path d="M12 24h112q14 0 14 16v38H12z" fill="${W}"/><path d="M138 74h16" /><path d="M24 36h28v18H24z" fill="${BLUE}"/><path d="M82 34h22v44H82z" fill="${Y}"/>${wheel(62)}`],
  [/\bcar\b|\bvan\b|suv|jeep/i, `<path d="M10 78V58l22-6 20-24h52l22 24 24 6v20z" fill="${BLUE}"/><path d="M42 52l16-18h18v18zM84 34h16l14 18H84z" fill="${W}"/>${wheel(40)}${wheel(120)}`],
  [/boat|dock/i, `<path d="M10 56h140l-22 28H32z" fill="${W}"/><path d="M76 56V12l40 38H76" fill="${Y}"/><path d="M4 92q12-8 24 0t24 0 24 0 24 0 24 0 24 0" stroke="${BLUE}"/>`],
  [/garage/i, house(`<path d="M42 58h76v36H42z" fill="${G}"/><path d="M42 70h76M42 82h76"/><circle cx="80" cy="89" r="2" fill="${INK}"/>`)],
  [/shed|barn|shop/i, house(`<path d="M52 56h56v38H52z" fill="${WOOD}"/><path d="M80 56v38M52 56l28 38M108 56 80 94"/>`, WOOD)],
  [/kitchen|pantry|laundry/i, `<path d="M12 12h42v82H12z" fill="${W}"/><path d="M12 40h42M46 24v8M46 50v14"/><path d="M62 52h88v42H62z" fill="${Y}"/><path d="M58 52h96M106 52v42M98 66v8M114 66v8"/><path d="M92 14h36v20H92z" fill="${G}"/>`],
  [/bath/i, `<path d="M14 56h132q0 32-26 32H40q-26 0-26-32z" fill="${W}"/><path d="M8 56h144M40 88v6M120 88v6"/><path d="M30 56V24q0-10 10-10t10 10" /><circle cx="70" cy="38" r="5" fill="${BLUE}"/><circle cx="86" cy="28" r="7" fill="${BLUE}"/>`],
  [/bed ?room|guest|dorm|my room/i, `<path d="M14 24v70M14 62h132v20H14zM146 62v32" fill="${BLUE}"/><path d="M22 46h34v16H22z" fill="${W}"/><path d="M104 10h34v28h-34z" fill="${Y}"/><path d="M121 10v28M104 24h34"/>`],
  [/office|den|study|school|work/i, `<path d="M10 56h140M20 56v38M140 56v38"/><path d="M100 56h40v26h-40z" fill="${WOOD}"/><path d="M114 69h12"/><path d="M38 16h50v30H38z" fill="${BLUE}"/><path d="M63 46v10"/>`],
  [/living|family|game|play/i, `<path d="M24 40h112v30H24z" fill="${R}"/><path d="M12 54h20v32H12zM128 54h20v32h-20zM32 68h96v18H32z" fill="${R}"/><path d="M80 40v28M22 86v8M138 86v8"/>`],
  [/basement|cellar/i, `<path d="M10 14h140v80H10z" fill="${G}"/><path d="M24 94V80h20V66h20V52h20V38h20V14" fill="${W}"/><path d="M122 44v50M136 44v50" />`],
  [/attic|loft/i, `<path d="M10 90 80 12l70 78z" fill="${WOOD}"/><path d="M50 90V62h26v28zM80 90V70h30v20z" fill="${W}"/><circle cx="80" cy="38" r="8" fill="${Y}"/>`],
  [/closet|locker|storage|hall|mud/i, `<path d="M26 10h108v84H26z" fill="${W}"/><path d="M80 10v84M72 50v10M88 50v10"/><path d="M34 18h38v24H34zM88 18h38v24H88z" fill="${G}"/>`],
  [/yard|garden|porch|deck|patio|driveway|green/i, `<path d="M4 94h152"/><path d="M50 94V60" stroke-width="7" stroke="${WOOD}"/><circle cx="50" cy="38" r="26" fill="#5f9e57"/><path d="M92 94V62l8-8 8 8v32M108 94V62l8-8 8 8v32M124 94V62l8-8 8 8v32" fill="${W}"/>`],
  [/house|home|cabin|lodge|camp|church|apartment|club|['’]s$/i, house(`<path d="M68 62h24v32H68z" fill="${Y}"/><path d="M34 56h20v16H34zM106 56h20v16h-20z" fill="${BLUE}"/>`)],
];
const ANY_ROOM = `<path d="M30 40h100v54H30z" fill="${WOOD}"/><path d="M30 40 44 18h72l14 22M80 18v22"/><path d="M62 56h36v14H62z" fill="${W}"/>`;

export const roomArt = (name) => svg('0 0 160 100', (ROOMS.find(([re]) => re.test(name || '')) || [0, ANY_ROOM])[1]);

export const micArt = () => svg('0 0 48 64', `<rect x="14" y="4" width="20" height="34" rx="10" fill="currentColor" stroke="none"/><path d="M6 28q0 18 18 18t18-18M24 46v12M14 58h20" stroke="currentColor" stroke-width="5"/>`, 'mic-art');

/** Where the microphone sits on an iPhone keyboard. */
export const keyboardArt = () => svg('0 0 240 96', `<rect x="4" y="4" width="232" height="88" rx="10" fill="${G}"/>
  ${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `<rect x="${14 + i * 27}" y="12" width="21" height="18" rx="3" fill="${W}" stroke="none"/>`).join('')}
  <rect x="62" y="38" width="116" height="18" rx="3" fill="${W}" stroke="none"/><rect x="14" y="38" width="42" height="18" rx="3" fill="${W}" stroke="none"/><rect x="184" y="38" width="42" height="18" rx="3" fill="${W}" stroke="none"/>
  <circle cx="206" cy="74" r="14" fill="${Y}"/><rect x="202" y="65" width="8" height="11" rx="4" fill="${INK}" stroke="none"/><path d="M199 73q0 7 7 7t7-7M206 80v3" stroke-width="2"/><path d="M130 74h48M168 66l12 8-12 8" stroke="${R}" stroke-width="5"/>`, 'keyboard-art');

// ---- furniture ----

// The first of these words in a spot decides the drawing: "top drawer of the desk" is a drawer.
const KINDS = {
  hook: /hook|peg ?board|wall|nail|hanger|rack|rafters?/i,
  shelf: /shel(?:f|ves)|ledge|mantel|bookcase/i,
  drawer: /drawers?/i,
  bin: /bin|box|boxes|tote|crate|bucket|tub|basket|container|case|tray|jar|can|cooler|carton/i,
  chest: /tool ?box|tool ?chest|chest|safe|console|glove ?box|glove compartment/i,
  bag: /bag|backpack|pouch|purse|duffel|suitcase|pocket|vest|jacket|coat/i,
  bench: /workbench|bench|table|desk|counter|nightstand|dresser|stand|seat|couch|sofa|chair|bed/i,
  cabinet: /cabinet|cupboard|closet|locker|wardrobe|fridge|freezer|pantry/i,
};
const LEVEL = { hook: 0, shelf: 1, cabinet: 2, bench: 3, drawer: 4, chest: 5, bin: 6, bag: 7, floor: 8 };

export function spotKind(spot) {
  if (!spot || /^(?:under|behind|below|beneath|next|by|near|beside|against|between|in front)/i.test(spot)) return 'floor';
  let kind = 'floor';
  let first = Infinity;
  for (const [name, re] of Object.entries(KINDS)) {
    const m = spot.match(new RegExp(`\\b(?:${re.source})(?:e?s)?\\b`, 'i'));
    // "toolbox" and "workbench" win over the shorter word inside them
    if (m && m.index < first) { first = m.index; kind = name; }
  }
  return kind;
}

export const spotColor = (spot) => (String(spot).match(/\b(red|blue|green|yellow|orange|black|white|gr[ae]y|purple|pink|brown|clear)\b/i)?.[1] || '').toLowerCase().replace('grey', 'gray');

/** Top of the wall down to the floor; "top shelf" above "bottom shelf". */
export function spotOrder(a, b) {
  const height = (s) => (/\b(?:top|upper|highest|first)\b/i.test(s) ? 0 : /\b(?:bottom|lower|lowest)\b/i.test(s) ? 2 : 1);
  return LEVEL[spotKind(a)] - LEVEL[spotKind(b)] || height(a) - height(b) || !a - !b || a.localeCompare(b);
}
