'use strict';
// The I Ching: casting (three coins, yarrow-stalk odds, or your own throws), and the King Wen hexagrams.
// A line value is 6 (old yin, changing), 7 (young yang), 8 (young yin) or 9 (old yang, changing).
// Lines are listed from the bottom (line 1) to the top (line 6).
const crypto = require('crypto');

// Trigrams by their lines, bottom to top (1 = yang).
const TRIGRAMS = {
  '111': { key: 'qian', name: 'Qian', image: 'Heaven', attribute: 'strong, creative', family: 'father', symbol: '☰' },
  '100': { key: 'zhen', name: 'Zhen', image: 'Thunder', attribute: 'arousing, movement', family: 'eldest son', symbol: '☳' },
  '010': { key: 'kan', name: 'Kan', image: 'Water', attribute: 'abysmal, dangerous', family: 'middle son', symbol: '☵' },
  '001': { key: 'gen', name: 'Gen', image: 'Mountain', attribute: 'keeping still', family: 'youngest son', symbol: '☶' },
  '000': { key: 'kun', name: 'Kun', image: 'Earth', attribute: 'receptive, yielding', family: 'mother', symbol: '☷' },
  '011': { key: 'xun', name: 'Xun', image: 'Wind / Wood', attribute: 'gentle, penetrating', family: 'eldest daughter', symbol: '☴' },
  '101': { key: 'li', name: 'Li', image: 'Fire', attribute: 'clinging, light-giving', family: 'middle daughter', symbol: '☲' },
  '110': { key: 'dui', name: 'Dui', image: 'Lake', attribute: 'joyous', family: 'youngest daughter', symbol: '☱' },
};

// King Wen number by [upper][lower] trigram.
const ORDER = ['qian', 'zhen', 'kan', 'gen', 'kun', 'xun', 'li', 'dui'];
const KING_WEN = {
  qian: [1, 25, 6, 33, 12, 44, 13, 10],
  zhen: [34, 51, 40, 62, 16, 32, 55, 54],
  kan: [5, 3, 29, 39, 8, 48, 63, 60],
  gen: [26, 27, 4, 52, 23, 18, 22, 41],
  kun: [11, 24, 7, 15, 2, 46, 36, 19],
  xun: [9, 42, 59, 53, 20, 57, 37, 61],
  li: [14, 21, 64, 56, 35, 50, 30, 38],
  dui: [43, 17, 47, 31, 45, 28, 49, 58],
};

const NAMES = [null,
  ['Qian', 'The Creative'], ['Kun', 'The Receptive'], ['Zhun', 'Difficulty at the Beginning'], ['Meng', 'Youthful Folly'],
  ['Xu', 'Waiting'], ['Song', 'Conflict'], ['Shi', 'The Army'], ['Bi', 'Holding Together'],
  ['Xiao Chu', 'Small Taming'], ['Lü', 'Treading'], ['Tai', 'Peace'], ['Pi', 'Standstill'],
  ['Tong Ren', 'Fellowship'], ['Da You', 'Great Possession'], ['Qian', 'Modesty'], ['Yu', 'Enthusiasm'],
  ['Sui', 'Following'], ['Gu', 'Work on What Has Been Spoiled'], ['Lin', 'Approach'], ['Guan', 'Contemplation'],
  ['Shi He', 'Biting Through'], ['Bi', 'Grace'], ['Bo', 'Splitting Apart'], ['Fu', 'Return'],
  ['Wu Wang', 'Innocence'], ['Da Chu', 'Great Taming'], ['Yi', 'Nourishment'], ['Da Guo', 'Great Exceeding'],
  ['Kan', 'The Abysmal (Water)'], ['Li', 'The Clinging (Fire)'], ['Xian', 'Influence'], ['Heng', 'Duration'],
  ['Dun', 'Retreat'], ['Da Zhuang', 'Great Power'], ['Jin', 'Progress'], ['Ming Yi', 'Darkening of the Light'],
  ['Jia Ren', 'The Family'], ['Kui', 'Opposition'], ['Jian', 'Obstruction'], ['Xie', 'Deliverance'],
  ['Sun', 'Decrease'], ['Yi', 'Increase'], ['Guai', 'Breakthrough'], ['Gou', 'Coming to Meet'],
  ['Cui', 'Gathering Together'], ['Sheng', 'Pushing Upward'], ['Kun', 'Oppression'], ['Jing', 'The Well'],
  ['Ge', 'Revolution'], ['Ding', 'The Cauldron'], ['Zhen', 'The Arousing (Thunder)'], ['Gen', 'Keeping Still (Mountain)'],
  ['Jian', 'Development'], ['Gui Mei', 'The Marrying Maiden'], ['Feng', 'Abundance'], ['Lü', 'The Wanderer'],
  ['Xun', 'The Gentle (Wind)'], ['Dui', 'The Joyous (Lake)'], ['Huan', 'Dispersion'], ['Jie', 'Limitation'],
  ['Zhong Fu', 'Inner Truth'], ['Xiao Guo', 'Small Exceeding'], ['Ji Ji', 'After Completion'], ['Wei Ji', 'Before Completion'],
];

const rnd = n => crypto.randomInt(n);

/** One line by three coins: heads 3, tails 2. */
function coinLine() { return [0, 0, 0].reduce(s => s + (rnd(2) ? 3 : 2), 0); }
/** One line with the yarrow-stalk odds: 6 = 1/16, 7 = 5/16, 8 = 7/16, 9 = 3/16. */
function yarrowLine() {
  const r = rnd(16);
  return r < 1 ? 6 : r < 6 ? 7 : r < 13 ? 8 : 9;
}
function cast(method = 'coins') {
  const f = method === 'yarrow' ? yarrowLine : coinLine;
  return Array.from({ length: 6 }, f);
}

/** Your own coin throws: each line as the number of heads (0–3), bottom first. */
function fromHeads(heads) {
  if (!Array.isArray(heads) || heads.length !== 6) throw new Error('Six throws are needed, from the bottom line up.');
  return heads.map(h => { const n = Number(h); if (!(n >= 0 && n <= 3) || !Number.isInteger(n)) throw new Error('Each throw is 0 to 3 heads.'); return 6 + n; });
}

const isYang = v => v === 7 || v === 9;
const isChanging = v => v === 6 || v === 9;

function hexagramFromBits(bits) {   // bits: '101101' bottom to top
  const lower = TRIGRAMS[bits.slice(0, 3)], upper = TRIGRAMS[bits.slice(3)];
  const number = KING_WEN[upper.key][ORDER.indexOf(lower.key)];
  const [pinyin, english] = NAMES[number];
  return { number, pinyin, english, char: String.fromCodePoint(0x4DC0 + number - 1), bits, upper, lower };
}

/** Read a cast: the primary hexagram, the changing lines, and the relating hexagram (if any line changes). */
function read(lines) {
  if (!Array.isArray(lines) || lines.length !== 6 || lines.some(v => ![6, 7, 8, 9].includes(v))) throw new Error('A cast is six lines, each 6, 7, 8 or 9.');
  const primary = hexagramFromBits(lines.map(v => isYang(v) ? '1' : '0').join(''));
  const changing = lines.map((v, i) => isChanging(v) ? i + 1 : 0).filter(Boolean);
  const relating = changing.length ? hexagramFromBits(lines.map(v => (isYang(v) !== isChanging(v)) ? '1' : '0').join('')) : null;
  return { lines, primary, changing, relating };
}

module.exports = { cast, fromHeads, read, hexagramFromBits, TRIGRAMS, KING_WEN, NAMES };
