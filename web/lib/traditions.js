'use strict';
// The two tracks Sage reads in, and the traditions the contemplative track draws on.

const TRADITIONS = {
  taoism: { label: 'Taoism', sources: 'Tao Te Ching (Laozi), Zhuangzi, Liezi, Neiye' },
  iching: { label: 'I Ching', sources: 'the Book of Changes: hexagram images, judgments, lines, the Ten Wings, trigram symbolism' },
  vedanta: { label: 'Upanishads & Vedanta', sources: 'the principal Upanishads, Bhagavad Gita, Ashtavakra Gita, Shankara, Ramana Maharshi' },
  buddhism: { label: 'Buddhist sutras', sources: 'Dhammapada, Pali suttas, Heart Sutra, Diamond Sutra, Lotus, Lankavatara, Nagarjuna, Shantideva' },
  zen: { label: 'Zen & Chan', sources: 'Huineng, Linji, Dogen, the koan collections (Mumonkan, Blue Cliff), Hakuin, Ryokan, Basho' },
  sufism: { label: 'Sufism', sources: 'Rumi, Hafiz, Attar, Ibn Arabi, Rabia, al-Ghazali, Kabir' },
  christian_mystics: { label: 'Christian mystics', sources: 'Meister Eckhart, The Cloud of Unknowing, Julian of Norwich, John of the Cross, Teresa of Avila, Jacob Boehme, Thomas Merton' },
  neoplatonism: { label: 'Neoplatonism', sources: 'Plotinus (Enneads), Porphyry, Iamblichus, Proclus, Pseudo-Dionysius' },
  gurdjieff: { label: 'Fourth Way', sources: 'Gurdjieff, Ouspensky, Jeanne de Salzmann, J. G. Bennett, Maurice Nicoll' },
  indigenous: { label: 'Indigenous philosophy', sources: 'Black Elk (through John G. Neihardt, and the DeMallie transcripts), Lame Deer (with Richard Erdoes), John Trudell; used where it fits, not as a quota' },
  jung: { label: 'Jung', sources: 'The Red Book, Aion, Memories Dreams Reflections, Psychology and Alchemy, Mysterium Coniunctionis, active imagination' },
  gnostic: { label: 'Gnosticism', sources: 'Gospel of Thomas, Gospel of Truth, Thunder Perfect Mind, other Nag Hammadi texts; only where it deepens the meditation' },
  hermetic: { label: 'Hermeticism', sources: 'Corpus Hermeticum (Poimandres), Asclepius, the Emerald Tablet; only where it deepens the meditation' },
};

const TRACKS = {
  contemplative: {
    label: 'Contemplative',
    noun: 'reading',
    daily: true,
    folder: 'Readings',
    brief: `A meditative, spiritual reading of one to two printed pages (about 650 to 1,000 words in all) that crystallizes one idea into a focus for meditation.`,
  },
  philosophy: {
    label: 'Philosophers',
    noun: 'study',
    daily: false,
    folder: 'Studies',
    brief: `A study reading of two to three printed pages (about 900 to 1,400 words) that works through one philosopher's main idea or one movement of a major book, closely and clearly, the way a good seminar would, ending with one idea to hold and a question to think with.`,
  },
};

const TTC_CHAPTERS = 81;

module.exports = { TRADITIONS, TRACKS, TTC_CHAPTERS };
