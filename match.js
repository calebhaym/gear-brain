// Finds things by similar words. Each line is a group of words that mean about the same thing.
// To teach the app for everyone, add a word to a line. (People also teach it in the app: "Also called".)
const GROUPS = `
drill, driver, impact driver, impact, power drill, cordless drill, drill driver, hammer drill
screwdriver, phillips, flathead, phillips head, flat head
wrench, spanner, ratchet, socket wrench, crescent wrench, adjustable wrench
socket, socket set
pliers, channel locks, vise grips, needle nose
allen key, allen wrench, hex key
tape measure, measuring tape, tape rule
duct tape, gorilla tape, packing tape, electrical tape, masking tape
utility knife, box cutter, razor knife, exacto knife
knife, pocket knife, pocketknife, blade, buck knife, multitool, multi tool, leatherman
saw, circular saw, skill saw, skilsaw, jigsaw, sawzall, reciprocating saw, hand saw, handsaw, miter saw
chainsaw, chain saw
sander, sandpaper
hammer, mallet, sledgehammer
nail, brad, tack
screw, bolt, fastener, hardware
glue, adhesive, super glue, epoxy, wood glue
level, laser level
extension cord, power cord, power strip, surge protector
air compressor, compressor, tire inflator, air pump, pump
flashlight, flash light, torch, headlamp, head lamp, lantern, spotlight
ladder, step ladder, stepladder, step stool
mower, lawn mower, lawnmower
trimmer, weed eater, weedeater, weed whacker, string trimmer, weedwacker
leaf blower, blower
shovel, spade
rake, hoe
hose, garden hose
vacuum, shop vac, vac
jumper cable, jumper cables, jump starter, booster cables
tow strap, ratchet strap, tie down, bungee, bungee cord, strap
rope, paracord, cord
gas can, fuel can, gas jug
shell, ammo, ammunition, bullet, round, cartridge, shotshell, shotgun shell
shotgun, gun, rifle, firearm, pistol, over under, 12 gauge, 20 gauge
choke, choke tube
ear protection, hearing protection, earmuffs, ear muffs, earplugs, ear plugs, ear pro, muffs
safety glasses, shooting glasses, eye protection, eye pro, goggles
glasses, sunglasses, shades, eyeglasses, spectacles, reading glasses
vest, shooting vest, hunting vest
camo, camouflage, hunting clothes
binoculars, binocs, binos, field glasses
rangefinder, range finder
scope, optic, red dot
decoy, duck call, game call, turkey call
trail camera, trail cam, game camera, game cam, deer cam
bow, crossbow, compound bow
arrow, broadhead, bolt
waders, boots, hunting boots, rubber boots
fishing rod, fishing pole, rod, pole, rod and reel
lure, bait, tackle, tackle box, fishing gear
tent, canopy, shelter
sleeping bag, bedroll
cooler, ice chest, yeti
backpack, pack, bookbag, book bag, rucksack, school bag
stove, camp stove, burner, grill
charger, charging cable, charging cord, phone charger, power adapter, power brick, charging block, wall plug
cable, cord, wire, lead
battery, battery pack, rechargeable battery
power bank, portable charger, battery bank
headphones, earbuds, ear buds, airpods, headset, earphones
controller, gamepad, joystick, remote control, xbox controller, playstation controller
remote, clicker, tv remote, remote control
console, xbox, playstation, ps5, ps4, nintendo, switch
laptop, computer, notebook computer, macbook, chromebook, pc
tablet, ipad, kindle
phone, iphone, cell phone, cellphone, smartphone
camera, gopro, webcam, camcorder
speaker, bluetooth speaker, soundbar
usb stick, flash drive, thumb drive, usb drive, memory stick
sd card, memory card
router, modem, wifi box
tv, television, monitor, screen
watch, smartwatch, apple watch
key, keychain, key ring, key fob, fob, spare key
wallet, billfold, purse, pocketbook, handbag
passport, travel document
paper, document, paperwork, form, file
birth certificate, social security card
license, id, id card, driver's license
receipt, invoice, bill
manual, instructions, owner's manual, instruction book
medicine, medication, pills, meds, prescription
first aid kit, first aid, bandage, band aid, band aids
scissors, shears
pen, marker, sharpie, pencil
light bulb, bulb, lightbulb
lighter, matches
umbrella, raincoat, rain jacket, poncho
jacket, coat, hoodie, sweatshirt
hat, cap, beanie
gloves, mittens, work gloves
shoes, sneakers, cleats
blanket, throw, comforter
christmas decorations, holiday decorations, christmas lights, ornaments, christmas stuff
suitcase, luggage, duffel, duffel bag, duffle, travel bag
broom, mop, dustpan
trash bag, garbage bag
iron, steamer
helmet, hard hat
ball, basketball, football, baseball, soccer ball
bike, bicycle
`;

const STOP = new Set(['the', 'a', 'an', 'my', 'our', 'of', 'and', 'some', 'that', 'this', 'these', 'those', 'your', 'to', 'for', 'with', 'from', 'one', 'pair', 'set']);

function singular(w) {
  if (w.length <= 3 || /(?:ss|us|is)$/.test(w)) return w;
  if (/ies$/.test(w)) return w.slice(0, -3) + 'y';
  if (/(?:x|ch|sh|ss|z)es$/.test(w)) return w.slice(0, -2);
  if (/s$/.test(w)) return w.slice(0, -1);
  return w;
}

const words = (s) => String(s || '').toLowerCase().replace(/['’`]/g, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(singular);

/** Same key = same name, ignoring case, plurals and "the/my". */
export function nameKey(s) {
  const all = words(s);
  const kept = all.filter((w) => !STOP.has(w));
  return (kept.length ? kept : all).join(' ');
}

const CONCEPTS = new Map(); // "impact driver" -> Set of group numbers
GROUPS.trim().split('\n').forEach((line, id) => line.split(',').forEach((phrase) => {
  const key = words(phrase).join(' ');
  if (!CONCEPTS.has(key)) CONCEPTS.set(key, new Set());
  CONCEPTS.get(key).add(id);
}));

// "key to the shed" -> units [key*, shed], where * marks the main word
function units(s) {
  const out = [];
  for (const part of words(s).join(' ').split(/ (?:and|plus) /)) {
    const [main, ...extra] = part.split(/ (?:for|to|with|from) /);
    const list = grouped(main);
    if (list.length) list[list.length - 1].head = true;
    out.push(...list, ...extra.flatMap(grouped));
  }
  return out;
}

function grouped(text) {
  const w = text.split(' ').filter((x) => x && !STOP.has(x));
  const out = [];
  for (let i = 0; i < w.length;) {
    let n = Math.min(3, w.length - i);
    while (n > 1 && !CONCEPTS.has(w.slice(i, i + n).join(' '))) n--;
    const key = w.slice(i, i + n).join(' ');
    out.push({ key, concepts: CONCEPTS.get(key), head: false });
    i += n;
  }
  return out;
}

function withinEdits(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return false;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length] <= max;
}

function unitScore(a, b) {
  if (a.key === b.key || a.key.replace(/ /g, '') === b.key.replace(/ /g, '')) return 1;
  let best = 0;
  const [short, long] = a.key.length < b.key.length ? [a.key, b.key] : [b.key, a.key];
  if (long.endsWith(' ' + short)) best = 0.9;
  else if ((' ' + long + ' ').includes(' ' + short + ' ')) best = 0.5;
  if (a.concepts && b.concepts && [...a.concepts].some((c) => b.concepts.has(c))) best = Math.max(best, 0.75);
  const size = Math.min(a.key.length, b.key.length);
  if (best < 0.8 && size >= 5 && a.key[0] === b.key[0] && withinEdits(a.key, b.key, size >= 8 ? 2 : 1)) best = 0.8;
  return best;
}

/** How well a phrase fits one name. score 0 to 1; head = how well the main words agree. */
export function compare(query, name) {
  if (nameKey(query) && nameKey(query) === nameKey(name)) return { score: 1, head: 1 };
  const q = units(query);
  const n = units(name);
  if (!q.length || !n.length) return { score: 0, head: 0 };
  const bestFor = (u, list) => Math.max(0, ...list.map((x) => unitScore(u, x)));
  let total = 0;
  let weight = 0;
  for (const u of q) { const w = u.head ? 2 : 1; total += w * bestFor(u, n); weight += w; }
  const heads = n.filter((u) => u.head);
  const head = Math.max(0, ...q.filter((u) => u.head).map((u) => bestFor(u, heads)));
  let score = 0.6 * (total / weight) + 0.4 * head;
  // "phone charger" against "laptop charger": each side has a detail the other lacks
  const unmatched = (from, against) => from.some((u) => !u.head && bestFor(u, against) < 0.5);
  if (unmatched(q, n) && unmatched(n, q)) score *= 0.75;
  return { score: Math.min(score, 0.99), head };
}

/** All items ranked against a phrase. exact = the name or an "also called" name is the same. */
export function search(query, items) {
  return items.map((item) => {
    let best = { score: 0, head: 0 };
    for (const name of [item.name, ...(item.aliases || [])]) {
      const r = compare(query, name);
      if (r.score > best.score) best = r;
    }
    return { item, ...best, exact: best.score === 1 };
  }).filter((r) => r.score >= 0.4).sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name));
}

/** For asking. sure = show as the answer; maybe = show as "could also be". */
export function lookup(query, items) {
  const all = search(query, items);
  const sure = all.filter((r) => r.score >= 0.7);
  return { sure, maybe: all.filter((r) => r.score < 0.7 && (!sure.length || r.score >= 0.55)) };
}

/** For saving: which existing items could this be? */
export function candidates(name, items) {
  const all = search(name, items);
  const exact = all.filter((r) => r.exact);
  return { exact, similar: all.filter((r) => !r.exact && r.head >= 0.7).slice(0, 3) };
}

/** "blue bin" fits "Garage / Big blue bin"; every word asked for must be there. */
export function locationFits(query, place, spot) {
  const q = grouped(words(query).filter((w) => !['in', 'on', 'at', 'under', 'by'].includes(w)).join(' '));
  const have = grouped(words(`${place} ${spot}`).join(' '));
  return q.length > 0 && q.every((u) => have.some((x) => unitScore(u, x) >= 0.75));
}
