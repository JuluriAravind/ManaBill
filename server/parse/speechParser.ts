import type { Language, MissingField, ParseResult, ParsedItem } from '../../shared/types.js';

/* Deterministic, offline parser for bill and purchase speech.
   Handles Telugu, Hindi and English sentences such as:
     en: "three kilos of tomatoes at thirty rupees per kilo"
     te: "మూడు కిలోల టమాటాలు కిలో ముప్పై రూపాయలు"
     hi: " teen kilo tamatar, kilo bees rupaye"
   Written in romanized Indic matching (Saaras STT often returns romanized
   text even for Telugu/Hindi speech) plus native-script word forms. */

// ---------------------------------------------------------------------------
// Number words
// ---------------------------------------------------------------------------

const TE_DIGITS: Record<string, number> = {
  'సున్నా': 0, 'బత్తీ': 0, 'ఒకటి': 1, 'ఒక': 1, 'ఒక్క': 1, 'రెండు': 2, 'మూడు': 3, 'నాలుగు': 4,
  'ఐదు': 5, 'ఆరు': 6, 'ఏడు': 7, 'ఏడున్నర': 7.5, 'ఎనిమిది': 8, 'తొమ్మిది': 9,
  'పది': 10, 'పదకొండు': 11, 'పన్నెండు': 12, 'పదమూడు': 13, 'పద్నాలుగు': 14,
  'పదిహేను': 15, 'పదహేను': 15, 'పదహారు': 16, 'పదిహేడు': 17, 'పద్దెనిమిది': 18,
  'పందొమ్మిది': 19, 'ఇరవై': 20, 'ముప్పై': 30, 'నలభై': 40, 'యాభై': 50,
  'అరవై': 60, 'డెబ్భై': 70, 'ఎనభై': 80, 'తొంభై': 90, 'వంద': 100, 'వెయ్యి': 1000,
  'అర': 0.5, 'సగం': 0.5, 'పావు': 0.25, 'అరకిలో': 0.5,
  'ముప్పావు': 0.75,
  'ఒకటిన్నర': 1.5, 'రెండున్నర': 2.5,
};

const HI_DIGITS: Record<string, number> = {
  'शून्य': 0, 'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5,
  'छह': 6, 'छः': 6, 'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10, 'ग्यारह': 11,
  'बारह': 12, 'तेरह': 13, 'चौदह': 14, 'पंद्रह': 15, 'पन्द्रह': 15, 'सोलह': 16,
  'सत्रह': 17, 'अठारह': 18, 'उन्नीस': 19, 'उन्नस': 19, 'बीस': 20, 'तीस': 30,
  'चालीस': 40, 'पचास': 50, 'साठ': 60, 'सत्तर': 70, 'अस्सी': 80, 'नब्बे': 90,
  'सौ': 100, 'हज़ार': 1000, 'हजार': 1000, 'आधा': 0.5, 'आधी': 0.5,
  'पाव': 0.25, 'चौथाई': 0.25, 'सवा': 1.25,
  'ढाई': 2.5, 'डेढ़': 1.5, 'देढ़': 1.5,
  'पौना': 0.75, 'तीन चौथाई': 0.75,
};

const EN_DIGITS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
  seventy: 70, eighty: 80, ninety: 90, hundred: 100, thousand: 1000,
  dozen: 12, half: 0.5, quarter: 0.25,
};

// Romanized Telugu/Hindi number words commonly produced by STT models.
const ROMAN_DIGITS: Record<string, number> = {
  // Telugu romanized
  okati: 1, okate: 1, okka: 1, ondu: 1, rendu: 2, mudu: 3, moodu: 3, nalugu: 4, aidu: 5,
  aaru: 6, aaruu: 6, edu: 7, yedu: 7, enimidi: 8, tommidi: 9, padi: 10,
  padakondu: 11, padamudu: 13, iravai: 20, irabai: 20, muppai: 30, nalabhai: 40,
  nalabhay: 40, yabhai: 50, yabhi: 50, arabhai: 60, arabhay: 60, debbai: 70,
  dabbai: 70, enabhai: 80, enabhay: 80, tombhai: 90, tombhay: 90, vanda: 100,
  veyyi: 1000, ara: 0.5, aara: 0.5, sagam: 0.5, paavu: 0.25,
  muppavu: 0.75, okatinnar: 1.5, rendunnar: 2.5,
  ddeddu: 1.5,
  // Hindi romanized (very common in code-mixed STT output)
  ek: 1, do: 2, teen: 3, tin: 3, char: 4, chaar: 4, panch: 5, paanch: 5,
  chah: 6, chhe: 6, saath: 7, saat: 7, aath: 8, nau: 9, bees: 20, bis: 20,
  tees: 30, chalis: 40, chaalees: 40, pachas: 50, pachaas: 50, saath2: 70,
  assi: 80, nabbe: 90, nabbey: 90, sau: 100, hazaar: 1000, hazar: 1000,
  aadha: 0.5, aadhaa: 0.5, paav: 0.25, pav: 0.25, dedh: 1.5, dhai: 2.5,
  sava: 1.25, dhaulai: 2.5, pauna: 0.75,
};

const ALL_DIGITS: Record<string, number> = { ...EN_DIGITS, ...TE_DIGITS, ...HI_DIGITS, ...ROMAN_DIGITS };

// ---------------------------------------------------------------------------
// Unit words — measurement, packaging, containers
// ---------------------------------------------------------------------------

const UNIT_WORDS: Record<string, string> = {
  // kilogram
  kilo: 'kg', kilos: 'kg', kgs: 'kg', kg: 'kg', kilogram: 'kg', kilograms: 'kg',
  kilolu: 'kg', kilola: 'kg', kilosu: 'kg', keeyo: 'kg', keelos: 'kg',
  किलो: 'kg', किलोग्राम: 'kg', केजी: 'kg',
  కిలో: 'kg', కిలోలు: 'kg', కిలోల: 'kg',
  కేజీ: 'kg', కేజీల: 'kg', కేజీలు: 'kg', కేజీకి: 'kg', కేజీలో: 'kg',
  // gram
  gram: 'g', grams: 'g', gms: 'g', gm: 'g',
  ग्राम: 'g', ग्राम्स: 'g', గ్రాము: 'g', గ్రాముల: 'g', గ్రాములు: 'g',
  // milligram
  mg: 'mg', milligram: 'mg', milligrams: 'mg',
  మిల్లీగ్రాము: 'mg', మిల్లీగ్రాములు: 'mg', मिलीग्राम: 'mg',
  // litre
  litre: 'l', liter: 'l', litres: 'l', liters: 'l', ltr: 'l', lt: 'l',
  लीटर: 'l', లీటర్: 'l', లీటర్లు: 'l', లీటరు: 'l', లీటర్ల: 'l',
  // millilitre
  ml: 'ml', millilitre: 'ml', milliliter: 'ml', millilitres: 'ml', milliliters: 'ml',
  మిల్లీలీటర్: 'ml', మిల్లీలీటర్లు: 'ml', मिलीलीटर: 'ml', एमएल: 'ml',
  // dozen
  dozen: 'dozen', dozens: 'dozen', dz: 'dozen', darjan: 'dozen',
  డజన్: 'dozen', డజన్లు: 'dozen', డజను: 'dozen', दर्जन: 'dozen',
  // piece / count
  piece: 'piece', pieces: 'piece', pcs: 'piece', pc: 'piece', nos: 'piece', each: 'piece',
  number: 'piece', numbers: 'piece',
  नग: 'piece', पीस: 'piece', पीसों: 'piece', टुकड़ा: 'piece', टुकड़े: 'piece', माला: 'piece',
  ముక్క: 'piece', ముక్కలు: 'piece', వంతు: 'piece', పీస్: 'piece', పీసులు: 'piece', ఒక్కటి: 'piece',
  // pair
  pair: 'pair', pairs: 'pair',
  జత: 'pair', జతలు: 'pair', जोड़ी: 'pair', जोड़ियां: 'pair', jodi: 'pair',
  // packet
  packet: 'packet', packets: 'packet', pack: 'packet', pkt: 'packet',
  पैकेट: 'packet', पैकेटों: 'packet', ప్యాకెట్: 'packet', ప్యాకెట్లు: 'packet', ప్యాకెట్టు: 'packet',
  // bundle
  bundle: 'bundle', bundles: 'bundle', kattalu: 'bundle', katta: 'bundle',
  కట్ట: 'bundle', కట్టలు: 'bundle', गट्ठा: 'bundle', गट्ठर: 'bundle', gattha: 'bundle',
  गड्डी: 'bundle',
  // bunch
  bunch: 'bunch', bunches: 'bunch',
  గుత్తి: 'bunch', గుత్తులు: 'bunch', गुच्छा: 'bunch', गुच्छे: 'bunch', guchha: 'bunch',
  // bag
  bag: 'bag', bags: 'bag', bori: 'bag', borlu: 'bag', bosta: 'bag', bora: 'bag',
  బస్తా: 'bag', బోర్లా: 'bag', బ్యాగ్: 'bag', బ్యాగులు: 'bag', సంచి: 'bag', సంచులు: 'bag',
  बोरी: 'bag', बैग: 'bag', थैला: 'bag', थैले: 'bag',
  // sack
  sack: 'sack', sacks: 'sack',
  గోనెసంచులు: 'sack', बोरियां: 'sack',
  // box
  box: 'box', boxes: 'box', boxlu: 'box', baaksu: 'box', baaksulu: 'box',
  బాక్స్: 'box', బాక్సు: 'box', బాక్సులు: 'box', బాక్సుల: 'box',
  बॉक्स: 'box',
  // carton
  carton: 'carton', cartons: 'carton',
  కార్టన్: 'carton', కార్టన్లు: 'carton', कार्टन: 'carton', गत्ता: 'carton',
  // bottle
  bottle: 'bottle', bottles: 'bottle',
  బాటిల్: 'bottle', బాటిళ్లు: 'bottle', బాటిల్స్: 'bottle', సీసా: 'bottle', సీసాలు: 'bottle',
  बोतल: 'bottle', बोतलें: 'bottle',
  // jar
  jar: 'jar', jars: 'jar',
  జార్: 'jar', జార్లు: 'jar', जार: 'jar', मर्तबान: 'jar',
  // tin / can
  tin: 'tin', tins: 'tin', టిన్: 'tin', టిన్లు: 'tin', टिन: 'tin',
  can: 'can', cans: 'can', క్యాన్: 'can', క్యాన్లు: 'can', कैन: 'can',
  // dabba (generic container)
  dabba: 'box', dibbe: 'box', डिब्बा: 'box', डिब्बे: 'box', డబ్బా: 'box', డబ్బాలు: 'box',
  डब्बा: 'box',
  // cup / glass
  cup: 'cup', cups: 'cup', కప్పు: 'cup', కప్పులు: 'cup', कप: 'cup',
  glass: 'glass', glasses: 'glass', tumbler: 'glass',
  గ్లాస్: 'glass', గ్లాసులు: 'glass', गिलास: 'glass',
  // tray
  tray: 'tray', trays: 'tray', ట్రే: 'tray', ట్రేలు: 'tray', ट्रे: 'tray', थाली: 'tray',
  // crate
  crate: 'crate', crates: 'crate', క్రేట్: 'crate', క్రేట్లు: 'crate', పెట్టె: 'crate',
  क्रेट: 'crate', टोकरा: 'crate',
  // basket
  basket: 'basket', baskets: 'basket', బుట్ట: 'basket', బుట్టలు: 'basket',
  टोकरी: 'basket', टोकरियां: 'basket',
};

// ---------------------------------------------------------------------------
// Clause separators & price markers
// ---------------------------------------------------------------------------

const ITEM_SEPARATORS = [
  /\.(?!\d)/g,
  /,\s*(?=\d)/g,
  /\b(?:and|also|plus|then|next|with)\b/gi,
  /\b(?:mariyu|inkoti|inko|tarvata)\b/gi,
  /\b(?:aur|phir|agey|isme)\b/gi,
  /(?:మరియు|మరి|ఇంకొ|ఇంకా|తర్వాత)/g,
  /(?:और|फिर|आगे)/g,
  /[;]| [,] /g,
];

const PRICE_MARKERS = [
  /\b(?:at|for|per|@|each|price|rate|of)\b/gi,
  /\b(?:rupees|rupee|rs\.?|₹)\b/gi,
  /\b(?:anna|ayas)\b/gi,
  /\b(?:rupaye|rupya|rs)\b/gi,
  /\b(?:రూపాయలు|రూపాయల|రూ)\b/g,
  /\b(?:रुपये|रुपए|रु)\b/g,
];

// English unit words used in the QTY_PATTERNS regex (digit + unit).
const QTY_PATTERNS: RegExp[] = [
  /([\d.]+)\s*(kg|kgs|kilo|kilos|gram|grams|g|gm|gms|mg|milligram|litre|litres|liter|liters|ltr|lt|l|ml|millilitre|milliliter|dozen|dz|piece|pieces|pcs|pc|pair|pairs|packet|packets|pack|pkt|bundle|bundles|bunch|bunches|bag|bags|sack|sacks|box|boxes|carton|cartons|bottle|bottles|jar|jars|tin|tins|can|cans|cup|cups|glass|glasses|tray|trays|crate|crates|basket|baskets|nos)\b/i,
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function wordsOf(text: string): string[] {
  return text.split(/[\s,،]+/).filter(Boolean);
}

function parseNumWord(w: string): number | null {
  const clean = w.toLowerCase().replace(/[.,]/g, '');
  if (/^\d+(\.\d+)?$/.test(clean)) return parseFloat(clean);
  if (clean in ALL_DIGITS) return ALL_DIGITS[clean];
  return null;
}

function splitClauses(transcript: string): string[] {
  let t = ' ' + transcript + ' ';
  for (const sep of ITEM_SEPARATORS) t = t.replace(sep, ' | ');
  return t.split('|').map((c) => c.trim()).filter(Boolean);
}

// ---------------------------------------------------------------------------
// Quantity extraction
// ---------------------------------------------------------------------------

/**
 * Look for a container/package unit word (box, tin, bottle, etc.) that has a
 * count number adjacent to it.  Returns {quantity, unit} or null.
 */
function findContainerWithCount(words: string[]): { quantity: number; unit: string } | null {
  for (let i = 0; i < words.length; i++) {
    const w = words[i]; const wl = w.toLowerCase().replace(/[.,]/g, '');
    const unitVal = UNIT_WORDS[w] ?? UNIT_WORDS[wl];
    if (!unitVal || MEASUREMENT_UNITS.has(unitVal)) continue; // skip kg/g/l/ml
    // Check for a count number AFTER the container word (డబ్బా ఒకటి)
    if (i + 1 < words.length) {
      const num = parseNumWord(words[i + 1]);
      if (num !== null && num > 0) return { quantity: num, unit: unitVal };
    }
    // Check for a count number BEFORE the container word (ఒక బాటిల్)
    if (i > 0) {
      const num = parseNumWord(words[i - 1]);
      // Avoid grabbing a measurement number (e.g. "10" in "10 kg ... dabba")
      const prevPrev = (words[i - 2] ?? '').toLowerCase().replace(/[.,]/g, '');
      if (num !== null && num > 0 && !(prevPrev in UNIT_WORDS)) {
        // Also skip if the previous word is right before a measurement unit
        const nextAfterNum = (words[i - 1 + 1] ?? '').toLowerCase().replace(/[.,]/g, '');
        // words[i-1+1] = words[i] which is the container itself, so this is fine
        return { quantity: num, unit: unitVal };
      }
    }
  }
  return null;
}

// Measurement units (weight/volume) — when BOTH a measurement and a container/
// package unit appear in one clause, the container + its count takes priority.
const MEASUREMENT_UNITS = new Set(['kg', 'g', 'mg', 'l', 'ml']);

function extractQuantity(clause: string): { quantity: number | null; unit: string | null } {
  // First, do a quick scan: if the clause has BOTH a measurement unit AND a
  // container/package unit with a count, prefer the container.  This handles
  // "10 కేజీలు పామాయిల్ డబ్బా ఒకటి" = 1 box (not 10 kg at ₹0.10).
  const words = wordsOf(clause);
  const containerHit = findContainerWithCount(words);
  if (containerHit) {
    // Verify there's also a measurement unit — the container override only
    // applies when BOTH are present (otherwise "2 boxes" is already correct).
    let hasMeasurement = false;
    for (let i = 0; i < words.length - 1; i++) {
      const w = words[i]; const wl = w.toLowerCase().replace(/[.,]/g, '');
      const isNum = /^\d+(\.\d+)?$/.test(wl) || wl in ALL_DIGITS;
      if (isNum) {
        const nxt = (words[i + 1] ?? ''); const nxtl = nxt.toLowerCase().replace(/[.,]/g, '');
        const u = UNIT_WORDS[nxt] ?? UNIT_WORDS[nxtl];
        if (u && MEASUREMENT_UNITS.has(u)) { hasMeasurement = true; break; }
      }
    }
    if (hasMeasurement) return containerHit;
  }

  for (const pat of QTY_PATTERNS) {
    const m = clause.match(pat);
    if (m) {
      const q = parseFloat(m[1]);
      const unit = UNIT_WORDS[m[2].toLowerCase()] ?? m[2].toLowerCase();
      if (Number.isFinite(q) && q > 0) return { quantity: q, unit };
    }
  }
  // Digit right before a native-script unit word.
  for (let i = 0; i < words.length - 1; i++) {
    if (/^\d+(\.\d+)?$/.test(words[i])) {
      const next = words[i + 1];
      if (next in UNIT_WORDS) return { quantity: parseFloat(words[i]), unit: UNIT_WORDS[next] };
    }
  }
  // Word-based number before a known unit word (lowercase match).
  for (let i = 0; i < words.length; i++) {
    const num = parseNumWord(words[i]);
    if (num !== null) {
      const next = (words[i + 1] ?? '').toLowerCase().replace(/[.,]/g, '');
      if (next in UNIT_WORDS) return { quantity: num, unit: UNIT_WORDS[next] };
    }
  }
  // Native-script number followed by native-script unit.
  for (let i = 0; i < words.length; i++) {
    const num = parseNumWord(words[i]);
    if (num !== null) {
      const next = words[i + 1] ?? '';
      if (next in UNIT_WORDS) return { quantity: num, unit: UNIT_WORDS[next] };
    }
  }
  // Allow one intervening word between number and unit.
  // Handles "10 బిస్కెట్ ప్యాకెట్లు" or "5 పెన్నుల బాక్సులు".
  for (let i = 0; i < words.length - 2; i++) {
    const num = parseNumWord(words[i]);
    if (num !== null && num > 0) {
      const middle = words[i + 1].toLowerCase().replace(/[.,]/g, '');
      if (parseNumWord(middle) !== null) continue;
      const unitCandidate = words[i + 2].toLowerCase().replace(/[.,]/g, '');
      if (unitCandidate in UNIT_WORDS) return { quantity: num, unit: UNIT_WORDS[unitCandidate] };
      if (words[i + 2] in UNIT_WORDS) return { quantity: num, unit: UNIT_WORDS[words[i + 2]] };
    }
  }
  // Reversed order fallback: "product unit price qty"
  // Common Telugu pattern: "కుర్కురే ప్యాకెట్లు 10 రూపాయలవి 2" (Kurkure packets ₹10-each 2)
  // Find a unit word anywhere, then pick a trailing number not followed by a currency suffix.
  let foundUnit: string | null = null;
  for (let i = 0; i < words.length; i++) {
    const w = words[i]; const wl = w.toLowerCase().replace(/[.,]/g, '');
    if (w in UNIT_WORDS) { foundUnit = UNIT_WORDS[w]; break; }
    if (wl in UNIT_WORDS) { foundUnit = UNIT_WORDS[wl]; break; }
  }
  if (foundUnit) {
    // Scan from end — the last bare number (not ₹-prefixed, not followed by currency) is qty.
    for (let i = words.length - 1; i >= 0; i--) {
      if (/^₹/.test(words[i])) continue;
      const num = parseNumWord(words[i]);
      if (num === null || num <= 0) continue;
      // Skip numbers at a qty-unit position (already checked above)
      const next = (words[i + 1] ?? '').toLowerCase().replace(/[.,]/g, '');
      if (next in UNIT_WORDS) continue;
      // Skip if followed by a currency/price suffix (this number is a price)
      if (/^(₹|rs|rupees|rupee|rupaye|rupayalu|rupayal|rupya|rupay|రూపాయలు|రూపాయల|రూపాయలవి|రూ|రూపీస్|रुपये|रुपए)$/i.test(next)) continue;
      return { quantity: num, unit: foundUnit };
    }
  }
  return { quantity: null, unit: null };
}

// ---------------------------------------------------------------------------
// Price extraction
// ---------------------------------------------------------------------------

function extractPrice(clause: string, unit: string | null): { unitPrice: number | null; perUnit: boolean } {
  const words = wordsOf(clause);
  const perUnitHints = ['per', 'each', 'ఒక్కటి', 'प्रति', 'prati', 'okati', 'kilo', 'kg'];
  let perUnit = false;
  for (let i = 0; i < words.length; i++) {
    const w = words[i].toLowerCase();
    if (perUnitHints.some((h) => w.includes(h)) && clause.toLowerCase().match(/\b(per|each|prati|प्रति|రూపాయల?\s*(కి|క)|rupaye\s*(kilo|kg|per))/)) {
      perUnit = true;
    }
  }
  const pricePatterns: RegExp[] = [
    /(?:₹|rs\.?)\s*(\d+(?:\.\d+)?)/i,
    /(\d+(?:\.\d+)?)\s*₹/,
    /(?:₹|rs\.?|rupees|rupee|rupaye|rupya|రూపాయలు|రూపాయల|रुपये|रुपए)\s*(\d+(?:\.\d+)?)/i,
    /(\d+(?:\.\d+)?)\s*(?:₹|rs\.?|rupees|rupee|rupaye|rupayalu|rupayal|rupya|rupay|రూపాయలు|రూపాయల|రూపాయలవి|రూ|रुपये|रुपए)/i,
    /(?:at|@|rate|price|ధర|రేటు|रेट|दाम|कीमत)\s*(\d+(?:\.\d+)?)/i,
  ];
  for (const pat of pricePatterns) {
    const m = clause.match(pat);
    if (m) {
      const v = parseFloat(m[1]);
      if (Number.isFinite(v) && v >= 0) return { unitPrice: v, perUnit: true };
    }
  }
  // Word-based price: "thirty rupees per kilo", "bees rupaye kilo".
  for (let i = 0; i < words.length; i++) {
    const num = parseNumWord(words[i]);
    if (num !== null) {
      const window = words.slice(Math.max(0, i - 2), i + 3).join(' ').toLowerCase();
      if (/rupee|rupaye|rupayalu|rupayal|rupay|rupya|rs|₹|రూపాయల|రూపాయలవి|రూ|రూపీస్|रुपये|रुपए|anna/.test(window)) {
        return { unitPrice: num, perUnit: true };
      }
    }
  }
  // Fallback: number closest to a currency marker.
  const lowerClause = clause.toLowerCase();
  if (/rupee|rupaye|rupayalu|rupayal|rupay|rs|₹|రూపాయల|రూపాయలవి|రూ|రూపీస్|रुपये|रुपए/.test(lowerClause)) {
    let currencyIdx = -1;
    for (let ci = 0; ci < words.length; ci++) {
      if (/^(rupees|rupee|rs\.?|₹|rupaye|rupya|anna|rupayalu|rupayal|rupay|రూపాయలు|రూపాయల|రూపాయలవి|రూ|రూపీస్|रुपये|रुपए|रु)$/i.test(words[ci].replace(/[.,]/g, ''))) {
        currencyIdx = ci;
        break;
      }
    }
    let bestNum: number | null = null;
    let bestDist = Infinity;
    for (let ci = 0; ci < words.length; ci++) {
      const num = parseNumWord(words[ci]);
      if (num !== null && num >= 1) {
        const dist = currencyIdx >= 0 ? Math.abs(ci - currencyIdx) : words.length - ci;
        if (dist < bestDist) { bestDist = dist; bestNum = num; }
      }
    }
    if (bestNum !== null) return { unitPrice: bestNum, perUnit: true };
  }
  void unit;
  return { unitPrice: null, perUnit };
}

// ---------------------------------------------------------------------------
// Stop words — filtered from product names
// ---------------------------------------------------------------------------

const STOP_WORDS = new Set([
  // English functional words, verbs, fillers
  'of', 'the', 'a', 'an', 'at', 'for', 'per', 'each', 'price', 'rate', 'rupees', 'rupee',
  'rs', '₹', 'rupayalu', 'rupayal', 'rupay', 'rupaye', 'rupya', 'anna', 'and', 'give',
  'add', 'include', 'put', 'delete', 'remove', 'change', 'increase', 'decrease', 'start',
  'cancel', 'discard', 'grand', 'paid', 'payment', 'received', 'balance', 'due', 'remaining',
  'discount', 'off', 'free', 'complimentary', 'offer', 'special', 'same', 'another', 'previous',
  'earlier', 'everything', 'amount',
  'jodo', 'jodо', 'daalo', 'dalo', 'kharido', 'joDo', 'please', 'want', 'need', 'take',
  'do', 'dena', 'karo', 'kilo', 'kg', 'grams', 'gram', 'litre', 'liter', 'rupees.',
  'like', 'so', 'well', 'just', 'actually', 'basically', 'right', 'yeah', 'yep', 'ya',
  'sure', 'got', 'get', 'me', 'my', 'some', 'more', 'i', 'we', 'you', 'it', 'is', 'that',
  'this', 'then', 'also', 'keep', 'make', 'total', 'bill', 'item', 'items',
  'chahiye', 'with', 'cost', 'costs', 'worth', 'cash', 'upi', 'gpay', 'phonepe', 'paytm',
  'inr',
  // "total" equivalents
  'motham', 'mottam', 'kul', 'మొత్తం', 'कुल',
  // spoken filler sounds
  'ah', 'uh', 'um', 'hmm', 'hm', 'err', 'oh', 'ok', 'okay', 'hey', 'haan', 'ha', 'arey', 'arre',
  'aa', 'aaa', 'mmm', 'aha', 'uhu', 'ehh',
  // Telugu romanized fillers, politeness, action words
  'andi', 'garu', 'babu', 'ante', 'adi', 'inka', 'inkaa', 'mari', 'le', 'naa', 'maa',
  'ee', 'ento', 'entho', 'abba', 'ayya', 'amma', 'ra', 'raa', 'nuvvu', 'meeru',
  'ivvu', 'ivvandi', 'kavali', 'kaavali', 'pettandi', 'pettu', 'cheppandi', 'cheppu',
  'ledu', 'undi', 'undhi', 'cheseyandi', 'cheyyandi', 'emo', 'entandi', 'emiti',
  'adhi', 'idhi', 'akkada', 'ikkada', 'manaki', 'ippudu', 'appudu',
  'chesuko', 'rayi', 'rayandi', 'teesuko', 'petti', 'pedthaanu',
  'veyi', 'kalupu', 'jodhinchu', 'teseyi', 'tolaaginchu', 'vaddu',
  // Telugu native script action/filler/function words
  'ఇవ్వండి', 'కావాలి', 'దయచేసి', 'ధర', 'రూపాయలు', 'రూ', 'రూపీస్',
  'అండి', 'గారు', 'బాబు', 'అంటే', 'ఇంకా', 'మరి', 'లే', 'నా', 'మా',
  'ఇవ్వు', 'పెట్టండి', 'పెట్టు', 'చెప్పండి', 'లేదు', 'ఉంది', 'ఇప్పుడు',
  'తీసుకో', 'పెట్టి', 'రాయండి', 'చేసుకో', 'ఏమిటి', 'అది', 'ఇది',
  'ఇవి', 'అవి', 'ఒక్కలో', 'ఒక్కొక్కటి', 'ఒక్కొక్క', 'ఆ', 'ఈ', 'రూపాయలవి',
  'వేయి', 'కలుపు', 'జోడించు', 'తీసేయి', 'తొలగించు', 'వద్దు',
  'పరిమాణం', 'మార్చు', 'పెంచు', 'తగ్గించు', 'రేటు',
  'కొత్త', 'బిల్లు', 'బిల్', 'రద్దు', 'క్యాన్సిల్',
  'ఖరీదు', 'దాం', 'డిస్కౌంట్', 'తగ్గింపు', 'ఉచితం', 'ఫ్రీ', 'ఆఫర్',
  'చెల్లించాడు', 'చెల్లించారు', 'డబ్బులు', 'నగదు', 'క్యాష్',
  'యూపీఐ', 'బాకీ', 'మిగిలింది', 'చిల్లర',
  'అదే', 'మరొకటి', 'ఇంకొకటి', 'అన్నీ',
  // Hindi romanized fillers, politeness, action words
  'toh', 'to', 'bas', 'accha', 'achha', 'ji', 'yaar', 'bhai', 'matlab', 'theek', 'thik',
  'sahi', 'nahi', 'nahin', 'kya', 'yeh', 'woh', 'ye', 'wo', 'hai', 'hain',
  'mein', 'mera', 'meri', 'se', 'ko', 'ka', 'ki', 'ke',
  'dekho', 'dekhiye', 'suniye', 'suno', 'bolo', 'boliye', 'dijiye', 'dijie',
  'rakho', 'rakhiye', 'lagao', 'lagaiye', 'wala', 'wali', 'wale',
  'likho', 'likhiye', 'batao', 'bataiye', 'lelo', 'lo',
  // Hindi native script action/filler/function words
  'देना', 'दीजिए', 'चाहिए', 'कृपया', 'रुपये', 'रुपए', 'भाव', 'रेट',
  'तो', 'बस', 'अच्छा', 'जी', 'यार', 'भाई', 'ठीक', 'सही', 'नहीं',
  'क्या', 'यह', 'वह', 'है', 'हैं', 'में', 'मेरा', 'मेरी', 'से',
  'रखो', 'रखिए', 'लगाओ', 'वाला', 'वाली', 'वाले', 'लिखो', 'बताओ', 'लो',
  'डालो', 'जोड़ो', 'शामिल', 'हटा', 'निकाल', 'मात्रा', 'बदलो', 'बढ़ाओ', 'कम',
  'नया', 'बिल', 'शुरू', 'रद्द', 'कैंसल',
  'दाम', 'कीमत', 'रकम',
  'छूट', 'डिस्काउंट', 'मुफ्त', 'फ्री', 'ऑफर',
  'पैसे', 'भुगतान', 'नकद', 'कैश', 'यूपीआई', 'बकाया', 'शेष', 'खुले',
  'वही', 'उसी', 'दूसरा', 'पहले', 'सब', 'सभी',
]);

// ---------------------------------------------------------------------------
// Product-name extraction
// ---------------------------------------------------------------------------

function extractProduct(clause: string): string | null {
  const words = wordsOf(clause);
  const out: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const clean = w.toLowerCase().replace(/[.,!?]/g, '');
    if (/^\d+(\.\d+)?$/.test(clean)) continue;
    if (/^₹/.test(clean)) continue;
    if (clean in ALL_DIGITS) continue;
    if (clean in UNIT_WORDS) continue;
    if (/^(rupees|rupee|rs|₹|rupaye|rupya|rupayalu|rupayal|rupay|anna|per|each|at|rate|price|for|chahiye|రూపాయల|రూ|రూపాయలు|రూపీస్|रुपये|रुपए|रु|ధర|రేటు|కి|క|కు|లో|కే|के|की|का|को|से|है|हैं|ఇచ్చు|wala|wali|wale|दाम|कीमत|रेट)$/.test(clean)) continue;
    if (STOP_WORDS.has(clean)) continue;
    out.push(w.replace(/[.,!?]/g, ''));
  }
  while (out.length > 0 && /^(?:of|ka|ki|yokka|యొక్క|के|की)$/i.test(out[out.length - 1])) out.pop();
  return out.length > 0 ? out.join(' ') : null;
}

// ---------------------------------------------------------------------------
// Total-price detection & helpers
// ---------------------------------------------------------------------------

function round2(n: number): number { return Math.round(n * 100) / 100; }

function extractTotalPrice(clause: string, qtyNum: number | null): number | null {
  const words = wordsOf(clause);
  const TOTAL_WORDS = /^(total|kul|motham|mottam|మొత్తం|कुल|totalu)$/i;
  for (let i = 0; i < words.length; i++) {
    const w = words[i].toLowerCase().replace(/[.,]/g, '');
    if (TOTAL_WORDS.test(w)) {
      // number after "total" — also strip ₹ prefix (మొత్తం ₹5000)
      if (i + 1 < words.length) {
        let nw = words[i + 1];
        if (nw.startsWith('₹')) nw = nw.slice(1);
        const num = parseNumWord(nw);
        if (num !== null && num > 0) return num;
      }
      // number before "total"
      if (i > 0) {
        let nw = words[i - 1];
        if (nw.startsWith('₹')) nw = nw.slice(1);
        const num = parseNumWord(nw);
        if (num !== null && num > 0) return num;
      }
    }
  }
  const bareNumbers: number[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i].toLowerCase().replace(/[.,]/g, '');
    const num = parseNumWord(w);
    if (num === null || num <= 0) continue;
    const next = (words[i + 1] ?? '').toLowerCase().replace(/[.,]/g, '');
    if (next in UNIT_WORDS) continue;
    if (qtyNum !== null && num === qtyNum) continue;
    bareNumbers.push(num);
  }
  if (bareNumbers.length === 1) return bareNumbers[0];
  if (bareNumbers.length > 1) return Math.max(...bareNumbers);
  return null;
}

// ---------------------------------------------------------------------------
// Multi-item clause splitting
// ---------------------------------------------------------------------------

function isQtyUnitAt(words: string[], i: number): boolean {
  if (i >= words.length - 1) return false;
  const w = words[i].toLowerCase().replace(/[.,]/g, '');
  const next = words[i + 1].toLowerCase().replace(/[.,]/g, '');
  const isNum = /^\d+(\.\d+)?$/.test(w) || w in ALL_DIGITS;
  return isNum && next in UNIT_WORDS;
}

function isPriceWord(w: string): boolean {
  return /^(rupees|rupee|rs\.?|₹|rupaye|rupya|anna|rupayalu|rupayal|rupay|per|each|at|rate|price|రూపాయలు|రూపాయల|రూ|రూపాయ|రూపీస్|रुपये|रुपए|रु|ధర|రేటు|दाम|कीमत|रेट|భాగం)$/i.test(w);
}

function resplitMultiItem(clauses: string[]): string[] {
  const out: string[] = [];
  for (const clause of clauses) {
    const words = wordsOf(clause);
    const anchors: number[] = [];
    for (let i = 0; i < words.length - 1; i++) {
      if (isQtyUnitAt(words, i)) anchors.push(i);
    }
    if (anchors.length <= 1) { out.push(clause); continue; }
    let prev = 0;
    for (let a = 0; a < anchors.length - 1; a++) {
      const afterUnit = anchors[a] + 2;
      const nextAnchor = anchors[a + 1];
      let lastPriceEnd = -1;
      for (let j = afterUnit; j < nextAnchor; j++) {
        const w = words[j].toLowerCase().replace(/[.,]/g, '');
        if (/^\d+(\.\d+)?$/.test(w) || w in ALL_DIGITS || isPriceWord(w)) lastPriceEnd = j + 1;
      }
      let splitAt: number;
      if (lastPriceEnd > afterUnit && lastPriceEnd <= nextAnchor) {
        splitAt = lastPriceEnd;
      } else {
        splitAt = nextAnchor;
        for (let j = nextAnchor - 1; j >= afterUnit; j--) {
          const w = words[j].toLowerCase().replace(/[.,]/g, '');
          const isNum = /^\d+(\.\d+)?$/.test(w) || w in ALL_DIGITS;
          if (isNum || w in UNIT_WORDS || STOP_WORDS.has(w) || isPriceWord(w)) break;
          splitAt = j;
        }
      }
      out.push(words.slice(prev, splitAt).join(' '));
      prev = splitAt;
    }
    out.push(words.slice(prev).join(' '));
  }
  return out;
}

// ---------------------------------------------------------------------------
// Main entry point
// ---------------------------------------------------------------------------

/**
 * Merge single-number orphan fragments back into the preceding clause.
 * Fixes over-splitting like "₹5-వి, 10" → ["₹5-వి", "10"] back to one clause.
 */
function mergeNumericOrphans(clauses: string[]): string[] {
  const out: string[] = [];
  for (const clause of clauses) {
    const words = wordsOf(clause);
    if (words.length === 1 && parseNumWord(words[0]) !== null && out.length > 0) {
      out[out.length - 1] += ' ' + clause;
    } else {
      out.push(clause);
    }
  }
  return out;
}

export function parseSpeech(transcript: string): ParseResult {
  const rawClauses = splitClauses(transcript);
  const merged = mergeNumericOrphans(rawClauses);
  const clauses = resplitMultiItem(merged);
  const items: ParsedItem[] = [];
  let pendingOrphanPrice: number | null = null; // for forward-merge

  const TOTAL_KW = /\b(total|motham|mottam)\b/i;
  const TOTAL_KW_NATIVE = /మొత్తం|कुल/;

  for (const clause of clauses) {
    if (clause.length < 2) continue;
    let { quantity, unit } = extractQuantity(clause);
    let unitPrice: number | null = null;

    // When a "total" keyword is present (మొత్తం, total, kul), try total-price
    // extraction FIRST so "మొత్తం ₹5000" is treated as a total, not per-unit.
    const hasTotal = TOTAL_KW.test(clause) || TOTAL_KW_NATIVE.test(clause);
    if (hasTotal) {
      const totalPrice = extractTotalPrice(clause, quantity);
      if (totalPrice !== null) {
        unitPrice = (quantity !== null && quantity > 0) ? round2(totalPrice / quantity) : totalPrice;
      }
    }

    // Standard per-unit price extraction.
    if (unitPrice === null) {
      ({ unitPrice } = extractPrice(clause, unit));
    }

    // Fallback: total-price from bare number (when no "total" keyword).
    if (unitPrice === null) {
      const totalPrice = extractTotalPrice(clause, quantity);
      if (totalPrice !== null) {
        unitPrice = (quantity !== null && quantity > 0) ? round2(totalPrice / quantity) : totalPrice;
      }
    }

    const product = extractProduct(clause);

    // If no quantity was found but we have a product AND a unit word exists
    // in the clause, default qty to 1. Handles "కేజీ టమాటాలు ₹50" = 1 kg.
    // Skip when "per/at" indicators suggest this is a rate description, not a
    // purchase ("tomatoes at thirty rupees per kilo" should NOT default to 1).
    if (quantity === null && product) {
      const clauseLower = clause.toLowerCase();
      const isRateDescription = /\b(per|at|rate|each|prati|प्रति)\b/i.test(clauseLower);
      if (!isRateDescription) {
        const cWords = wordsOf(clause);
        for (const cw of cWords) {
          const cwl = cw.toLowerCase().replace(/[.,]/g, '');
          const u = UNIT_WORDS[cw] ?? UNIT_WORDS[cwl];
          if (u) { quantity = 1; unit = u; break; }
        }
        // No unit word at all but we have product + price → default 1 piece.
        // Handles "పచ్చిమిరపకాయలు ₹50" (green chillies ₹50).
        if (quantity === null && unitPrice !== null) {
          quantity = 1;
          unit = 'piece';
        }
      }
    }

    // Orphan price fragment (price found, no product).
    if (!product && unitPrice !== null) {
      // Try backward merge into previous item missing a price.
      if (items.length > 0 && items[items.length - 1].unitPrice === null) {
        items[items.length - 1].unitPrice = unitPrice;
        items[items.length - 1].missing = items[items.length - 1].missing.filter(m => m !== 'unitPrice');
      } else {
        // Can't merge backward — save for forward merge into the next item.
        // Handles "100 రూపాయలు, 2 లీటర్ల థమ్స్ అప్ బాటిల్" where price
        // precedes the product it belongs to.
        pendingOrphanPrice = unitPrice;
      }
      continue;
    }

    // Apply a pending orphan price from a preceding price-only clause.
    if (unitPrice === null && pendingOrphanPrice !== null) {
      unitPrice = pendingOrphanPrice;
      pendingOrphanPrice = null;
    } else if (pendingOrphanPrice !== null) {
      pendingOrphanPrice = null; // discard if current item already has a price
    }

    const missing: MissingField[] = [];
    if (!product) missing.push('product');
    if (quantity === null) missing.push('quantity');
    if (!unit) missing.push('unit');
    if (unitPrice === null) missing.push('unitPrice');
    if (!product || (missing.includes('product') && unitPrice === null)) continue;
    items.push({ product: product ?? '', quantity, unit, unitPrice, missing });
  }
  return { transcript, items };
}
