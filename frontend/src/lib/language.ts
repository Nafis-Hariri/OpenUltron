/**
 * Which language the user just spoke, so the answer comes back in it.
 * Hindi is written in Devanagari; Indonesian uses Latin letters like English,
 * so it needs words of its own to be told apart from it.
 */

/** Hindi words people type or say in Latin letters. None of them is an English word. */
const HINGLISH =
  /\b(kya|kyu|kyun|kyon|hai|hain|nahi|nahin|mujhe|mera|meri|mere|tum|tumhara|aap|aapka|kaise|kaisa|kaun|kahan|kab|karo|karna|kar|raha|rahi|rahe|batao|bata|chahiye|accha|acha|theek|thik|haan|abhi|yaar|bhai|kitna|kitne|aur|mein|hoon|gaya|dikhao|chalao|kholo|bolo|suno|aaj|kal|mausam)\b/gi;

/**
 * Indonesian words English never uses: they say a sentence is Indonesian.
 * Indonesian is Latin script and shares a word or two with English ("jam"), so two
 * of these (or one in a two-word sentence) are needed before it counts.
 */
const INDONESIAN = new Set(
  (
    'yang dan atau dengan untuk dari di ke ini itu saya aku kamu anda kita kami mereka dia apa apakah ' +
    'bagaimana gimana kapan dimana mana siapa mengapa kenapa berapa tolong mohon coba bisa boleh tidak ' +
    'nggak gak enggak sudah belum akan sedang mau ingin perlu harus sekarang nanti besok kemarin hari jam ' +
    'menit detik pagi siang sore malam subuh cuaca berita ingat ingatkan lupakan lupa buka tutup nyalakan ' +
    'matikan pasang putar berhenti diam tunggu cukup terima kasih selamat nama namaku suka juga tapi kalau ' +
    'karena ada dong sih deh pun nya kah pak bu mas mbak kakak maaf'
  ).split(/\s+/),
);

/** Is this sentence Hindi? One Hindi name in an English sentence doesn't make it Hindi. */
export function isHindi(text: string): boolean {
  const words = text.match(/[\p{L}\p{M}]+/gu) ?? [];
  const deva = words.filter((w) => /[\u0900-\u097f]/.test(w)).length;
  return deva > 0 && deva >= words.length / 3;
}

/** Is this sentence Indonesian? Two of its own words, or one in a very short sentence. */
export function isIndonesian(text: string): boolean {
  const words = text.match(/[\p{L}\p{M}]+/gu) ?? [];
  if (!words.length || isHindi(text)) return false;
  if (words.some((w) => /[^\p{Script=Latin}\p{M}]/u.test(w))) return false; // another script: not Indonesian
  const hits = words.filter((w) => INDONESIAN.has(w.toLowerCase())).length;
  return (hits >= 2 && hits >= words.length / 4) || (hits === 1 && words.length <= 3);
}

/** Added to the rules for one answer: the language of what was just said, so earlier talk in another one doesn't decide. */
export function replyIn(said: string, lang: string): string {
  if (!/^en/.test(lang)) return ''; // Hindi, Portuguese and Indonesian are chosen in Settings
  const words = said.match(/[\p{L}\p{M}]+/gu) ?? [];
  if (!words.length) return '';
  const hinglish = said.match(HINGLISH)?.length ?? 0;
  if (isHindi(said) || (hinglish >= 2 && hinglish >= words.length / 4) || (hinglish === 1 && words.length <= 3))
    return ' The user just spoke Hindi: answer this in simple Hindi, in Devanagari script.';
  if (isIndonesian(said)) return ' The user just spoke Indonesian: answer this in Indonesian (Bahasa Indonesia), in everyday words.';
  if (words.some((w) => /[^\p{Script=Latin}\p{M}\u0900-\u097f]/u.test(w))) return ' Answer in the language of the user’s last message.';
  return ' The user just spoke English: answer this in English only, whatever language was used earlier.';
}

/** The voice that reads an answer: Hindi in Devanagari, Indonesian when it is Indonesian, else the one chosen in Settings. */
export function voiceFor(text: string, lang: string): string {
  if (isHindi(text)) return 'hi-IN';
  if (/^id/i.test(lang)) return lang; // Indonesian chosen: everything is read in it
  if (/^en/i.test(lang) && isIndonesian(text)) return 'id-ID'; // answered in Indonesian although English was chosen
  return lang;
}
