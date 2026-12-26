import { expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ invoke: async (_: string, c: { text?: string; lang?: string }) => ({ said: c.lang === 'id-ID' ? 'Aplikasi dibuka.' : 'Opening Clock.' }) }));

import { parseCommand, runCommand } from './commands';

const NOW = new Date(2026, 2, 1, 15, 0); // 1 March 2026, 3 pm
const said = (s: string, linked = false) => parseCommand(s, linked, NOW);

it.each([
  ['nyalakan lampu', { action: 'torch', number: 1 }],
  ['matikan senter', { action: 'torch', number: 0 }],
  ['tolong nyalakan lampu dong', { action: 'torch', number: 1 }],
  ['volume 40', { action: 'volume', number: 40 }],
  ['volume 80 persen', { action: 'volume', number: 80 }],
  ['naikkan volume', { action: 'louder' }],
  ['kecilkan suara', { action: 'quieter' }],
  ['matikan suara', { action: 'volume', number: 0 }],
  ['jeda', { action: 'pause' }],
  ['lanjutkan', { action: 'play' }],
  ['lagu berikutnya', { action: 'next' }],
  ['lagu sebelumnya', { action: 'previous' }],
  ['pasang alarm jam 7 pagi', { action: 'alarm', hour: 7, minute: 0, text: '' }],
  ['atur alarm 7:30 malam', { action: 'alarm', hour: 19, minute: 30, text: '' }],
  ['bangunkan aku jam 5 pagi', { action: 'alarm', hour: 5, minute: 0, text: 'Bangun' }],
  ['pasang timer 10 menit', { action: 'timer', number: 600 }],
  ['timer sepuluh menit', { action: 'timer', number: 600 }],
  ['ingatkan aku 20 menit lagi untuk cek kompor', { action: 'remindin', number: 1200, text: 'cek kompor' }],
  ['ingatkan aku untuk meregangkan badan dalam satu jam', { action: 'remindin', number: 3600, text: 'meregangkan badan' }],
  ['ingatkan aku jam 5 sore untuk menelepon ibu', { action: 'remindat', hour: 17, minute: 0, text: 'menelepon ibu' }],
  ['ingatkan aku besok jam 9 untuk bayar sewa', { action: 'remindat', hour: 9, minute: 0, text: 'bayar sewa' }],
  ['berapa baterai', { action: 'battery' }],
  ['buka pengaturan wifi', { action: 'settings', text: 'wifi' }],
  ['buka setelan', { action: 'settings', text: 'main' }],
  ['telepon 08123456789', { action: 'call', text: '08123456789' }],
  ['buka whatsapp', { action: 'open', text: 'whatsapp' }],
  ['buka aplikasi WhatsApp', { action: 'open', text: 'WhatsApp' }],
  ['putar lagu Melukis Senja', { action: 'playthis', text: 'Melukis Senja' }],
])('%s', (text, want) => expect(said(text)).toEqual(want));

it.each(['apa cuaca di Jakarta hari ini', 'jelaskan teori relativitas', 'ingat bahwa saya parkir di lantai 3'])(
  'leaves "%s" to the AI',
  (text) => expect(said(text)).toBeNull(),
);

it('linked to the PC, the PC does them unless you say "di hp"', () => {
  expect(said('buka whatsapp', true)).toBeNull();
  expect(said('buka whatsapp di hp', true)).toEqual({ action: 'open', text: 'whatsapp' });
  expect(said('nyalakan lampu di hp', true)).toEqual({ action: 'torch', number: 1 });
});

it('answers in Indonesian when the phone speaks Indonesian', async () => {
  expect(await runCommand({ action: 'open', text: 'whatsapp' }, 'id-ID')).toBe('Aplikasi dibuka.');
  expect(await runCommand({ action: 'toofar' }, 'id-ID')).toBe('Saya bisa memasang pengingat sampai 24 jam ke depan.');
  expect(await runCommand({ action: 'toofar' }, 'en-IN')).toBe('I can set reminders up to 24 hours ahead for now.');
});
