import { describe, expect, it } from 'vitest';
import { isHindi, isIndonesian, replyIn, voiceFor } from './language';

describe('isHindi (which voice reads it)', () => {
  it.each(['आज मौसम अच्छा है', 'YouTube Music खोल दिया, sir', 'नमस्ते'])('Hindi: %s', (t) => expect(isHindi(t)).toBe(true));
  it.each(['The word is नमस्ते, it means hello to you', 'Good morning, sir', '12:30', ''])('not Hindi: %s', (t) => expect(isHindi(t)).toBe(false));
});

describe('isIndonesian', () => {
  it.each([
    'apa cuaca di Jakarta hari ini',
    'tolong nyalakan lampu senter',
    'ingatkan aku 10 menit lagi untuk mematikan kompor',
    'jam berapa sekarang',
    'buka whatsapp dong',
  ])('Indonesian: %s', (t) => expect(isIndonesian(t)).toBe(true));
  it.each([
    'What is the weather today?',
    'Set a timer for 10 minutes',
    'Play Tum Hi Ho by Arijit Singh on the speaker',
    'Good morning, sir',
    'आज मौसम अच्छा है',
    '12:30',
    '',
  ])('not Indonesian: %s', (t) => expect(isIndonesian(t)).toBe(false));
});

describe('replyIn', () => {
  it.each(['What is the weather today?', 'Call me tomorrow', 'Switch to humanoid', 'Play Tum Hi Ho by Arijit Singh on the speaker'])('English: %s', (t) =>
    expect(replyIn(t, 'en-IN')).toMatch(/in English only/),
  );
  it.each(['आज मौसम कैसा है', 'aaj mausam kaisa hai', 'mujhe batao kya time hua', 'kya hai'])('Hindi: %s', (t) =>
    expect(replyIn(t, 'en-IN')).toMatch(/in simple Hindi/),
  );
  it.each(['apa cuaca di Jakarta hari ini', 'tolong nyalakan lampu', 'jam berapa sekarang'])('Indonesian: %s', (t) =>
    expect(replyIn(t, 'en-IN')).toMatch(/in Indonesian/),
  );
  it('leaves a language chosen in Settings alone', () => {
    expect(replyIn('What is the weather?', 'hi-IN')).toBe('');
    expect(replyIn('What is the weather?', 'pt-BR')).toBe('');
    expect(replyIn('Apa cuaca hari ini?', 'id-ID')).toBe('');
  });
  it('says nothing about numbers alone', () => expect(replyIn('12', 'en-IN')).toBe(''));
});

describe('voiceFor (which Android voice reads the answer)', () => {
  it('reads Hindi in Hindi', () => expect(voiceFor('नमस्ते, मैं अल्ट्रॉन हूँ', 'en-IN')).toBe('hi-IN'));
  it('keeps the chosen language', () => expect(voiceFor('Apa kabar?', 'id-ID')).toBe('id-ID'));
  it('reads an Indonesian answer in Indonesian, though English was chosen', () => expect(voiceFor('Cuaca di Jakarta cerah.', 'en-IN')).toBe('id-ID'));
  it('reads English in English', () => expect(voiceFor('It is sunny in Jakarta.', 'en-GB')).toBe('en-GB'));
});
