/**
 * Instant phone commands, understood here without an AI: they work at once, offline and with no key.
 * Each pattern must cover the whole sentence; anything longer goes to the AI or to Pilot.
 * Adapted from Vikas Kashyap's Ultron phone app (mobile/src/phone/commands.ts). CommandPlugin.kt does them.
 */
import { invoke } from '@tauri-apps/api/core';

export type Command = { action: string; text?: string; number?: number; hour?: number; minute?: number };

/** "7", "7:30 am", "19:05", "noon": the next time the clock shows that. */
export function nextClock(text: string, now: Date, morning = false): Date | null {
  const t = text.trim().toLowerCase().replace(/\./g, '').replace(/\s*o'?clock/, '');
  let h: number, mi = 0, half = '';
  if (t === 'noon' || t === 'midnight') h = t === 'noon' ? 12 : 0;
  else {
    const m = t.match(/^(\d{1,2})(?:[: ](\d{2}))?\s*(am|pm)?$/);
    if (!m) return null;
    h = Number(m[1]);
    mi = Number(m[2] ?? 0);
    half = m[3] ?? '';
    if (h > 23 || mi > 59 || (half && (h < 1 || h > 12))) return null;
    if (half) h = (h % 12) + (half === 'pm' ? 12 : 0);
  }
  const at = new Date(now);
  at.setHours(h, mi, 0, 0);
  // A bare "7" may mean the evening, whichever comes first; "wake me at 7" never does.
  const vague = !half && h >= 1 && h <= 12 && t !== 'noon' && !morning;
  while (at <= now) at.setTime(at.getTime() + (vague ? 12 : 24) * 3600_000);
  return at;
}

const UNIT: Record<string, number> = { s: 1, m: 60, h: 3600 };
const WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, five: 5, ten: 10, fifteen: 15, twenty: 20, thirty: 30 };
const SPAN = String.raw`(\d{1,4}|an?|one|two|three|five|ten|fifteen|twenty|thirty)\s*-?\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?)`;
const seconds = (n: string, unit: string) => (WORDS[n.toLowerCase()] ?? Number(n)) * UNIT[unit[0].toLowerCase()];
const CLOCK = String.raw`([\d:. ]+(?:[ap]\.?m\.?)?|noon|midnight)`;
const NAME = String.raw`([\p{L}\p{M}\p{N} .'&+-]{1,40}?)(?: app)?`;
const PIECE = String.raw`(?:(?:the|this|my) )?(?:song|track|music|video|playback|audio)`;

const alarm = (at: Date | null, text = ''): Command | null =>
  at && { action: 'alarm', hour: at.getHours(), minute: at.getMinutes(), text: text.trim() };
// A reminder is an alarm or timer with your words on it: the clock app rings on time, also after a restart.
// ponytail: so it reaches 24 hours ahead; later days need the calendar.
const DAY = 24 * 3600_000;
const remindIn = (what: string, s: number): Command => (s >= 1 && s * 1000 <= DAY ? { action: 'remindin', number: s, text: what.trim() } : { action: 'toofar' });
function remindAt(what: string, clock: string, tomorrow: boolean, now: Date): Command | null {
  // "tomorrow at 9" is its morning; read it from midnight.
  const from = tomorrow ? new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, -1) : now;
  const at = nextClock(clock, from, tomorrow);
  if (!at) return null;
  return at.getTime() - now.getTime() > DAY ? { action: 'toofar' } : { action: 'remindat', hour: at.getHours(), minute: at.getMinutes(), text: what.trim() };
}
const torch = (how: string): Command => ({ action: 'torch', number: /on|enable/i.test(how) ? 1 : 0 });
const LIGHT = String.raw`(?:the |my )?(?:flash ?light|torch(?: ?light)?)`;

/** Android settings pages, by what people call them. CommandPlugin.kt has the same names. */
const PAGES: Record<string, string> = {
  '': 'main', phone: 'main', wifi: 'wifi', 'wi-fi': 'wifi', bluetooth: 'bluetooth', display: 'display', screen: 'display', sound: 'sound',
  volume: 'sound', battery: 'battery', storage: 'storage', apps: 'apps', app: 'apps', location: 'location', notification: 'notifications', notifications: 'notifications',
};

type Rule = [string, (m: RegExpMatchArray, now: Date) => Command | null];
const RULES: Rule[] = [
  [`(?:pause|stop|halt)(?: playing)? ${PIECE}|pause|stop playing`, () => ({ action: 'pause' })],
  [`(?:resume|continue|unpause)(?: playing)? ${PIECE}|play (?:some |the |my )?music`, () => ({ action: 'play' })],
  ['(?:(?:play|skip to|go to) )?(?:the )?next (?:song|track|video)|skip (?:this |the )?(?:song|track|video)', () => ({ action: 'next' })],
  ['(?:(?:play|go (?:back )?to) )?(?:the )?(?:previous|last) (?:song|track|video)', () => ({ action: 'previous' })],
  ['(?:turn )?(?:the )?volume (up|down)|turn (up|down) (?:the )?volume|(?:make it |play it )?(louder|quieter)', (m) => ({ action: /up|louder/i.test(m[1] ?? m[2] ?? m[3]) ? 'louder' : 'quieter' })],
  ['(?:set (?:the |my )?|turn (?:the |my )?)?volume (?:to |at )?(\\d{1,3})\\s*(?:%|percent)?', (m) => (Number(m[1]) <= 100 ? { action: 'volume', number: Number(m[1]) } : null)],
  ['mute(?: (?:the )?(?:sound|volume|music|phone))?', () => ({ action: 'volume', number: 0 })],
  [`(?:turn|switch) (on|off) ${LIGHT}|(enable|disable) ${LIGHT}|(?:turn |switch )?${LIGHT} (on|off)`, (m) => torch(m[1] ?? m[2] ?? m[3])],
  [`(?:set|create|make) (?:an |my )?alarm (?:for |at )?${CLOCK}(?: (?:called|named|for|to) (.{1,60}))?`, (m, now) => alarm(nextClock(m[1], now), m[2])],
  [`wake me(?: up)? at ${CLOCK}`, (m, now) => alarm(nextClock(m[1], now, true), 'Wake up')],
  [
    `(?:(?:set|start) (?:a |an )?)?(?:timer (?:for |of )?${SPAN}|${SPAN} timer)`,
    (m) => {
      const s = seconds(m[1] ?? m[3], m[2] ?? m[4]);
      return s >= 1 && s <= 86400 ? { action: 'timer', number: s } : null;
    },
  ],
  [`remind me (?:in|after) ${SPAN} (?:to|about|that) (.{2,100})`, (m) => remindIn(m[3], seconds(m[1], m[2]))],
  [`remind me (?:to|about|that) (.{2,100}?) (?:in|after) ${SPAN}`, (m) => remindIn(m[1], seconds(m[2], m[3]))],
  [`remind me (tomorrow )?at ${CLOCK}( tomorrow)? (?:to|about|that) (.{2,100})`, (m, now) => remindAt(m[4], m[2], !!(m[1] || m[3]), now)],
  [`remind me (tomorrow )?(?:to|about|that) (.{2,100}?)( tomorrow)? at ${CLOCK}( tomorrow)?`, (m, now) => remindAt(m[2], m[4], !!(m[1] || m[3] || m[5]), now)],
  ["what(?:'?s| is) (?:my |the )?battery(?: level| status| percentage)?|how much battery (?:do i have|is left)(?: left)?|(?:my )?battery (?:level|status|percentage)", () => ({ action: 'battery' })],
  ['(?:open|show|go to) (?:the |my )?(?:([\\p{L}-]+) )?settings', (m) => {
    const page = PAGES[(m[1] ?? '').toLowerCase()];
    return page ? { action: 'settings', text: page } : null;
  }],
  // A number only: names need the contacts permission, which comes later.
  ['(?:call|dial|phone) (\\+?[\\d ()-]{3,20})', (m) => ({ action: 'call', text: m[1].replace(/[^\d+]/g, '') })],
  ['play (?!(?:me |a |an |the |some |any |my )*(?:games?|quiz|chess|cards|trivia|music|songs?|videos?|something|anything|along|with|it|that|this|them|one|store)$)(?!.*\\b(?:game|quiz|chess|with me|and then)\\b)(.{2,80})', (m) => {
    const what = m[1].replace(/^(?:me )?(?:(?:a|the|this|some) )?(?:(?:song|track|video)s? (?:called|named|of|by) )?/i, '').trim();
    const on = what.match(/^(.{2,}) (?:on|in|with) (youtube|spotify)$/i);
    return what.split(/\s+/).length > 10 ? null : { action: 'playthis', text: on ? on[1] : what };
  }],
  // Last, and only when the phone really has such an app: "open the door" goes to the AI.
  [`(?:open|launch|start) (?:the |my )?${NAME}`, (m) => ({ action: 'open', text: m[1].trim() })],
];

// ------------------------------------------------------------- Bahasa Indonesia
// The same instant commands in Indonesian ("nyalakan lampu", "pasang alarm jam 7"),
// so an Indonesian speaker gets them at once too, with no AI in between.
const ID_NUM: Record<string, number> = {
  satu: 1, dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6, tujuh: 7, delapan: 8, sembilan: 9,
  sepuluh: 10, sebelas: 11, 'dua belas': 12, 'lima belas': 15, 'dua puluh': 20, 'tiga puluh': 30,
};
const ID_UNIT: Record<string, number> = { detik: 1, menit: 60, jam: 3600 };
const ID_SPAN = String.raw`(\d{1,4}|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|sebelas|dua belas|lima belas|dua puluh|tiga puluh)\s*-?\s*(detik|menit|jam)`;
const idSeconds = (n: string, unit: string): number => (ID_NUM[n.toLowerCase()] ?? Number(n)) * ID_UNIT[unit.toLowerCase()];
/** "7", "7:30", "19.30" and the word that says which half of the day. */
const ID_CLOCK = String.raw`(\d{1,2}(?:[:.]\d{2})?)\s*(pagi|subuh|siang|sore|malam)?`;

/** "jam 7", "pukul 19.30", "7 malam": the next time the clock shows that. */
function idClock(digits: string, period = '', now: Date, tomorrow = false): Date | null {
  const m = digits.match(/^(\d{1,2})(?:[:.](\d{2}))?$/);
  if (!m) return null;
  let h = Number(m[1]);
  const mi = Number(m[2] ?? 0);
  if (h > 23 || mi > 59) return null;
  const p = period.toLowerCase();
  if (p === 'pagi' || p === 'subuh') h = h === 12 ? 0 : h; // "jam 12 pagi" is midnight
  else if (p === 'siang' && h >= 1 && h <= 4) h += 12; // "jam 2 siang" is 14:00
  else if (p === 'sore' && h >= 1 && h <= 6) h += 12; // "jam 5 sore" is 17:00
  else if (p === 'malam' && h >= 5 && h <= 11) h += 12; // "jam 8 malam" is 20:00; "jam 1 malam" stays 01:00
  else if (p === 'malam' && h === 12) h = 0;
  const at = new Date(now);
  at.setHours(h, mi, 0, 0);
  if (tomorrow) {
    at.setDate(at.getDate() + 1);
    return at > now ? at : null;
  }
  // A bare hour ("jam 7") means the next time it shows, morning or evening.
  const vague = !p && h >= 1 && h <= 12;
  while (at <= now) at.setTime(at.getTime() + (vague ? 12 : 24) * 3600_000);
  return at;
}
const idAlarm = (digits: string, period: string | undefined, text: string, now: Date): Command | null =>
  alarm(idClock(digits, period ?? '', now), text);
function idRemindAt(what: string, digits: string, period: string | undefined, tomorrow: boolean, now: Date): Command | null {
  const at = idClock(digits, period ?? '', now, tomorrow);
  if (!at) return null;
  return at.getTime() - now.getTime() > DAY ? { action: 'toofar' } : { action: 'remindat', hour: at.getHours(), minute: at.getMinutes(), text: what.trim() };
}
const ID_WANT = String.raw`(?:untuk|supaya|agar|buat|biar)`;
const ID_PAGES: Record<string, string> = {
  '': 'main', utama: 'main', wifi: 'wifi', 'wi-fi': 'wifi', bluetooth: 'bluetooth', layar: 'display', tampilan: 'display',
  suara: 'sound', baterai: 'battery', penyimpanan: 'storage', memori: 'storage', aplikasi: 'apps', app: 'apps',
  lokasi: 'location', notifikasi: 'notifications',
};

const ID_RULES: Rule[] = [
  [`jeda|pause|(?:hentikan|setop) (?:lagu|musik|pemutaran)|berhenti memutar`, () => ({ action: 'pause' })],
  [`(?:lanjutkan|lanjut|putar|mainkan)(?: (?:lagu|musik))?|putar musik`, () => ({ action: 'play' })],
  [`(?:lagu|musik) (?:berikutnya|selanjutnya)|(?:lewati|skip|next)(?: (?:lagu|musik) ini)?|ganti (?:lagu|musik)`, () => ({ action: 'next' })],
  [`(?:lagu|musik) (?:sebelumnya|tadi)|previous|kembali ke (?:lagu|musik) (?:sebelumnya|tadi)`, () => ({ action: 'previous' })],
  [`(?:naikkan|besarkan|keraskan|tinggikan|tambah) (?:volume|suara)|volume (?:naik|lebih keras)|lebih keras`, () => ({ action: 'louder' })],
  [`(?:kecilkan|kurangi|turunkan|pelankan) (?:volume|suara)|volume (?:turun|lebih kecil)|lebih pelan`, () => ({ action: 'quieter' })],
  [`(?:setel |atur |ubah |jadikan )?volume (?:jadi |ke |menjadi |sampai )?(\\d{1,3})\\s*(?:%|persen)?`, (m) => (Number(m[1]) <= 100 ? { action: 'volume', number: Number(m[1]) } : null)],
  [`(?:matikan|bisu(?:kan)?|senyapkan) (?:suara|volume|musik)(?:nya)?|mode senyap|bisu`, () => ({ action: 'volume', number: 0 })],
  [`(?:nyalakan|hidupkan|nyalain|pasang) (?:senter|lampu(?: senter| sorot| kilat)?|flash ?light)(?:nya)?|(?:senter|lampu senter) (?:nyala|hidup)`, () => ({ action: 'torch', number: 1 })],
  [`(?:matikan|padamkan|matiin) (?:senter|lampu(?: senter| sorot| kilat)?|flash ?light)(?:nya)?|(?:senter|lampu senter) (?:mati|padam)`, () => ({ action: 'torch', number: 0 })],
  [`(?:pasang|setel|atur|buat|bikin) alarm (?:untuk |pukul |jam )?${ID_CLOCK}(?: ${ID_WANT} (.{1,60}))?`, (m, now) => idAlarm(m[1], m[2], m[3] ?? '', now)],
  [`bangunkan (?:aku|saya) (?:pukul |jam )?${ID_CLOCK}`, (m, now) => idAlarm(m[1], m[2], 'Bangun', now)],
  [
    `(?:(?:pasang|setel|mulai|buat|bikin) (?:timer|penghitung waktu)(?: selama| untuk)? ?${ID_SPAN}|(?:timer|penghitung waktu) ${ID_SPAN})`,
    (m) => {
      const s = idSeconds(m[1] ?? m[3], m[2] ?? m[4]);
      return s >= 1 && s <= 86400 ? { action: 'timer', number: s } : null;
    },
  ],
  [`ingatkan (?:aku|saya) (?:(?:dalam|setelah) )?${ID_SPAN}(?: lagi)? ${ID_WANT} (.{2,100})`, (m) => remindIn(m[3], idSeconds(m[1], m[2]))],
  [`ingatkan (?:aku|saya) ${ID_WANT} (.{2,100}?) (?:dalam|setelah) ${ID_SPAN}`, (m) => remindIn(m[1], idSeconds(m[2], m[3]))],
  [`ingatkan (?:aku|saya) (besok\\s+)?(?:pukul |jam )?${ID_CLOCK} ${ID_WANT} (.{2,100})`, (m, now) => idRemindAt(m[4], m[2], m[3], !!m[1], now)],
  [`ingatkan (?:aku|saya) (besok\\s+)?${ID_WANT} (.{2,100}?) (?:pukul |jam )?${ID_CLOCK}`, (m, now) => idRemindAt(m[2], m[3], m[4], !!m[1], now)],
  [`(?:berapa (?:sisa )?baterai|baterai (?:berapa|tinggal berapa|ku berapa|saya berapa)|status baterai|cek baterai|persentase baterai)(?: (?:ku|saya|aku|hp|ponsel|sekarang))*`, () => ({ action: 'battery' })],
  [`buka (?:pengaturan|setelan)(?: (wifi|wi-fi|bluetooth|layar|tampilan|suara|baterai|penyimpanan|memori|aplikasi|lokasi|notifikasi))?`, (m) => {
    const page = ID_PAGES[(m[1] ?? '').toLowerCase()];
    return page ? { action: 'settings', text: page } : null;
  }],
  [`(?:telepon|telpon|panggil|hubungi) (\\+?[\\d ()-]{3,20})`, (m) => ({ action: 'call', text: m[1].replace(/[^\d+]/g, '') })],
  [`(?:buka|jalankan) (?:aplikasi |app )?${NAME}`, (m) => ({ action: 'open', text: m[1].trim() })],
  [`(?:putar(?:kan)?|mainkan|nyanyikan) (.{2,80})`, (m) => (m[1].split(/\s+/).length > 10 ? null : { action: 'playthis', text: m[1].replace(/^(?:lagu|musik) /i, '').trim() })],
];

// Not \W: that also strips Hindi letters and vowel signs.
const FILLER = /^[^\p{L}\p{M}\p{N}+]*((hey|ok|okay)\s+)?(ultron[\s,.!]+)?((please|can you|could you|tolong|mohon|coba)\s+)*|([\s,]+(please|ultron|sir|tolong|dong|ya|deh|kak|pak|bu))*[^\p{L}\p{M}\p{N}%]*$/giu;
const ON_PHONE = /(?:\s+(?:on|in) (?:my |the |this )?(?:phone|mobile)|\s+(?:di|pada) (?:hp|ponsel|telepon|hp-?ku|ponselku|hp ini|ponsel ini|telepon genggam))$/i;

/** The command *said* is, or null when it is for the AI. *linked*: the PC does these, unless you say "on my phone". */
export function parseCommand(said: string, linked = false, now = new Date()): Command | null {
  const words = said.trim().replace(FILLER, '');
  if (linked && !ON_PHONE.test(words)) return null;
  const text = words.replace(ON_PHONE, '').trim();
  for (const [pattern, act] of [...RULES, ...ID_RULES]) {
    const m = text.match(new RegExp(`^(?:${pattern})$`, 'iu'));
    const command = m && act(m, now);
    if (command) return command;
  }
  return null;
}

/** Does it. What Ultron says, or null when the phone can't (no such app): then the AI gets the sentence. *lang*: the reply's language. */
export const runCommand = (c: Command, lang = 'en'): Promise<string | null> =>
  c.action === 'toofar' ? Promise.resolve(/^id/i.test(lang) ? 'Saya bisa memasang pengingat sampai 24 jam ke depan.' : 'I can set reminders up to 24 hours ahead for now.') :
  invoke<{ said?: string }>('plugin:ultroncommand|run', { ...c, lang }).then((r) => r.said || null, () => null);
