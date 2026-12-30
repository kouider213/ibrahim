import axios from 'axios';
import { env } from '../config/env.js';
import { supabase } from '../integrations/supabase.js';
import type { Namespace } from 'socket.io';
import { SOCKET_EVENTS } from '../config/constants.js';
import { isOut, noteFailure } from '../integrations/credit-guard.js';

let _io: Namespace | null = null;

export function initDispatcher(io: Namespace): void {
  _io = io;
}

// ── Nettoyage texte pour TTS ─────────────────────────────────

// Noms de voitures → phonétique française pour ElevenLabs
const CAR_PHONETICS: Array<[RegExp, string]> = [
  [/\bJumpy\b/gi,    'Djompi'],
  [/\bDuster\b/gi,   'Douster'],
  [/\bCreta\b/gi,    'Kréta'],
  [/\bTiguan\b/gi,   'Tigouane'],
  [/\bTucson\b/gi,   'Touksone'],
  [/\bSorento\b/gi,  'Sorento'],
  [/\bOutlander\b/gi,'Outlandeur'],
  [/\bTransporter\b/gi,'Transporteur'],
];

export function cleanTextForTTS(text: string): string {
  let t = text;

  // 22/11 Kouider : son prénom se prononce « Kwi-dère », pas « Kou-i-dère » → écrit comme il se dit pour la voix
  t = t.replace(/\bKouider\b/g, 'Kwider').replace(/\bKOUIDER\b/g, 'KWIDER').replace(/\bkouider\b/g, 'kwider');

  // 0. ARABIZI → son phonétique (darija écrite avec chiffres) AVANT lecture vocale.
  //    3=ع→"aa", 7=ح→"h", 9=ق→"k", 5=خ→"kh", 2=ء→"". UNIQUEMENT quand le chiffre touche
  //    une lettre (ex "3andek", "ch7al", "9adach") → on NE TOUCHE PAS aux vrais nombres (1200€, 150).
  const ARABIZI: Record<string, string> = { '3': 'aa', '7': 'h', '9': 'k', '5': 'kh', '2': '' };
  t = t.replace(/(?<=[a-zA-ZÀ-ÿ])[37952]|[37952](?=[a-zA-ZÀ-ÿ])/g, (m) => ARABIZI[m] ?? m);

  // 1a. Supprimer toutes les URLs (visuelles uniquement — jamais lues à voix haute)
  t = t.replace(/^📹\s+https?:\/\/\S+\s*$/gm, '');
  t = t.replace(/https?:\/\/[^\s\])"']+/g, '');

  // 1b. Supprimer les numéros de téléphone (inutiles à l'oral)
  t = t.replace(/(?:\+?\d[\d\s\-().]{7,}\d)/g, 'numéro disponible sur l\'appli');

  // 2. Supprimer les séparateurs --- / *** / ___
  t = t.replace(/^[-*_]{2,}\s*$/gm, '');

  // 3. Markdown gras/italique → texte brut
  t = t.replace(/\*{1,3}([^*\n]+)\*{1,3}/g, '$1');
  t = t.replace(/_{1,2}([^_\n]+)_{1,2}/g, '$1');

  // 4. Titres markdown
  t = t.replace(/^#{1,6}\s+/gm, '');

  // 5. Liens markdown
  t = t.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');

  // 6. Numéros de liste "1." / "2." en début de ligne → naturel
  t = t.replace(/^\s*\d+\.\s+/gm, '');

  // 7. Bullets - / * / • en début de ligne
  t = t.replace(/^[\s]*[-*•]\s+/gm, '');

  // 8. Flèche → → "au" ou "jusqu'au"
  t = t.replace(/\s*→\s*/g, ' au ');
  t = t.replace(/\s*->\s*/g, ' au ');

  // 9. Blocs de code
  t = t.replace(/```[\s\S]*?```/g, '');
  t = t.replace(/`([^`]+)`/g, '$1');

  // 10. Emojis
  t = t.replace(/[\u{1F300}-\u{1FFFF}]|[\u{2600}-\u{27BF}]|[\u{FE00}-\u{FEFF}]|[\u{1F000}-\u{1F9FF}]/gu, '');

  // 11. Phonétique française pour noms de voitures
  for (const [re, phonetic] of CAR_PHONETICS) {
    t = t.replace(re, phonetic);
  }

  // 12. Lignes vides multiples → une seule
  t = t.replace(/\n{3,}/g, '\n\n');

  // 13. Espaces multiples
  t = t.replace(/[ \t]{2,}/g, ' ');

  return t.trim();
}

// ── ElevenLabs TTS ────────────────────────────────────────────

const EL_VOICE_SETTINGS = {
  stability:         0.5,
  similarity_boost:  0.8,
  style:             0.2,
  use_speaker_boost: true,
};

// Always use multilingual_v2 — turbo_v2_5 produces Spanish-like phonetics with French voices
const ARABIC_SCRIPT_RE = /[؀-ۿ]/;
// Marqueurs darija latine (arabizi inclus) → réponse en darija même sans script arabe.
const DARIJA_LATIN_RE = /\b(wesh|rak|raki|rani|kayen|makanch|bzaf|mli7|mlih|chhal|ch7al|kifach|3andek|3andi|khoya|sahbi|labas|nchallah|hamdoullah|gouli|nta|nti|darki|safi|wahda|tnin|jdid)\b|[a-z][37952][a-z]/i;
function isArabicish(text: string): boolean {
  return ARABIC_SCRIPT_RE.test(text) || DARIJA_LATIN_RE.test(text);
}
function pickTTSModel(text: string): { model_id: string; language_code: string } {
  return isArabicish(text)
    ? { model_id: 'eleven_multilingual_v2', language_code: 'ar' }
    : { model_id: 'eleven_multilingual_v2', language_code: 'fr' };
}
// Voix : auto-switch → voix arabe dédiée (si configurée) quand la réponse est en
// darija/arabe ; sinon voix de base (français/espagnol/anglais).
function pickVoiceId(text: string): string {
  if (env.ELEVENLABS_VOICE_ID_AR && isArabicish(text)) return env.ELEVENLABS_VOICE_ID_AR;
  return env.ELEVENLABS_VOICE_ID;
}

// ── Gemini TTS (free tier) — secours quand ElevenLabs est mort/quota fini ─────
// Renvoie un WAV complet (PCM 24kHz wrappé) — decodeAudioData côté client le lit
// comme le MP3, aucun changement frontend requis.
function pcmToWav(pcm: Buffer, sampleRate = 24_000): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);          // fmt chunk size
  header.writeUInt16LE(1, 20);           // PCM
  header.writeUInt16LE(1, 22);           // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28); // byte rate (16-bit mono)
  header.writeUInt16LE(2, 32);           // block align
  header.writeUInt16LE(16, 34);          // bits per sample
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

// 04/11 : le quota GRATUIT de Gemini TTS = ~10 voix / jour / modèle (2.5-flash épuisé à 11h30). Chaque modèle a son propre
// quota → on enchaîne les modèles ; un modèle qui répond 429 est mis de côté 3 h.
const TTS_MODELS = (process.env['GEMINI_TTS_MODELS'] || 'gemini-2.5-flash-preview-tts,gemini-2.5-pro-preview-tts,gemini-3.8-flash-tts,gemini-3.1-flash-tts-preview,gemini-3.8-flash-lite-tts').split(',').map(x => x.trim()).filter(Boolean);
const ttsOut = new Map<string, number>();
export async function synthesizeVoiceGemini(text: string, opts: { voice?: string; style?: string } = {}): Promise<Buffer | null> {
  const geminiKey = process.env['GEMINI_API_KEY'];
  if (!geminiKey) return null;
  for (const model of TTS_MODELS) {
    if ((ttsOut.get(model) ?? 0) > Date.now()) continue;
    try {
      const { data } = await axios.post(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiKey}`,
        {
          // 04/11 : les modèles 3.x LISENT la consigne de style à voix haute (« Lis ce texte comme Jarvis… » entendu
          // dans l'audio) et refusent systemInstruction → consigne seulement pour 2.5 ; 3.x = texte seul (voix Charon).
          contents: [{ parts: [{ text: (opts.style && model.includes('2.5') ? `${opts.style}\n` : '') + cleanTextForTTS(text) }] }],
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: opts.voice ?? 'Kore' } } },
          },
        },
        { timeout: opts.voice ? 60_000 : 25_000 },
      );
      const part = data.candidates?.[0]?.content?.parts?.[0]?.inlineData as { data?: string; mimeType?: string } | undefined;
      if (!part?.data) throw new Error('Gemini TTS empty audio');
      const raw = Buffer.from(part.data, 'base64');
      // 2.5 / 3.1 : PCM brut (audio/l16) ; 3.8 : déjà un WAV
      const wav = raw.subarray(0, 4).toString('ascii') === 'RIFF' ? raw : pcmToWav(raw);
      console.log(`[gemini-tts] ✅ ${model} — ${wav.length} bytes WAV`);
      return wav;
    } catch (err) {
      const st = (err as { response?: { status?: number } }).response?.status;
      if (st === 429 || st === 404) ttsOut.set(model, Date.now() + (st === 429 ? 3 : 24) * 3600_000);
      else if (st === 503) ttsOut.set(model, Date.now() + 5 * 60_000);   // surchargé : on passe au suivant 5 min
      console.error(`[gemini-tts] ${model} failed:`, st ?? (err instanceof Error ? err.message : String(err)));
    }
  }
  return null;
}

// fast = modèle flash (latence ~75 ms) : pour les vrais appels, où chaque seconde compte.
// Dernier secours SANS clé ni crédit : voix Google Traduction (MP3, morceaux de ≤ 190 caractères).
/** 02/12 : voix NATURELLE gratuite et illimitée (Microsoft « Rémy », homme, multilingue — la voix des pubs).
 *  Secours des vocaux WhatsApp quand la voix clonée de Kouider ne marche pas : le client ne doit jamais entendre un robot. */
export async function synthesizeVoiceRemy(text: string, prosody: { rate?: string; pitch?: string } = {}, voice = 'fr-FR-RemyMultilingualNeural'): Promise<Buffer | null> {
  try {
    const { MsEdgeTTS, OUTPUT_FORMAT } = await import('msedge-tts');
    const tts = new MsEdgeTTS();
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(cleanTextForTTS(text).slice(0, 2500), prosody);
    const chunks: Buffer[] = [];
    await new Promise<void>((res, rej) => {
      const t = setTimeout(() => rej(new Error('timeout')), 60_000);
      audioStream.on('data', (c: Buffer) => chunks.push(c));
      audioStream.on('end', () => { clearTimeout(t); res(); });
      audioStream.on('error', (e: Error) => { clearTimeout(t); rej(e); });
    });
    try { tts.close(); } catch { /* */ }
    return chunks.length ? Buffer.concat(chunks) : null;
  } catch (err) {
    console.error('[remy-tts] failed:', err instanceof Error ? err.message : String(err));
    return null;
  }
}

/** 30/12 : voix douce du jeu « Mon monde » (la même que ses fichiers son). */
export const synthesizeKidVoice = (text: string): Promise<Buffer | null> => synthesizeVoiceRemy(text, { rate: '-12%', pitch: '+8%' }, 'fr-FR-VivienneMultilingualNeural');

export async function synthesizeVoiceFree(text: string): Promise<Buffer | null> {
  const chunks: string[] = [];
  let cur = '';
  for (const w of cleanTextForTTS(text).slice(0, 1500).split(/\s+/)) {
    if (cur && (cur + ' ' + w).length > 190) { chunks.push(cur); cur = ''; }
    cur = cur ? cur + ' ' + w : w.slice(0, 190);
  }
  if (cur) chunks.push(cur);
  try {
    const parts: Buffer[] = [];
    for (const q of chunks) {
      const { data } = await axios.get<ArrayBuffer>('https://translate.google.com/translate_tts', {
        params: { ie: 'UTF-8', tl: 'fr', client: 'tw-ob', q },
        headers: { 'User-Agent': 'Mozilla/5.0' }, responseType: 'arraybuffer', timeout: 10_000,
      });
      parts.push(Buffer.from(data));
    }
    const mp3 = Buffer.concat(parts);
    console.log(`[free-tts] ✅ dernier secours — ${mp3.length} bytes MP3`);
    return mp3.length ? mp3 : null;
  } catch (err) {
    console.error('[free-tts] failed:', err instanceof Error ? err.message : String(err));
    return null;
  }
}

export async function synthesizeVoice(text: string, fast = false): Promise<Buffer | null> {
  if (isOut('elevenlabs')) return (await synthesizeVoiceGemini(text)) ?? synthesizeVoiceFree(text);
  const picked = pickTTSModel(text);
  const model_id = fast ? 'eleven_flash_v2_5' : picked.model_id;
  const { language_code } = picked;
  const voiceId = pickVoiceId(text);
  try {
    const response = await axios.post<ArrayBuffer>(
      `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`,
      { text: cleanTextForTTS(text), model_id, language_code, voice_settings: EL_VOICE_SETTINGS },
      {
        headers: { 'xi-api-key': env.ELEVENLABS_API_KEY, 'Content-Type': 'application/json', 'Accept': 'audio/mpeg' },
        responseType: 'arraybuffer',
        timeout:      15_000,
      },
    );
    return Buffer.from(response.data);
  } catch (err) {
    console.error('[elevenlabs] TTS failed:', err instanceof Error ? err.message : String(err));
    noteFailure('elevenlabs', err);
    // Secours gratuits : quota/abonnement ElevenLabs fini → Gemini TTS (WAV) → voix Google sans clé (MP3)
    return (await synthesizeVoiceGemini(text)) ?? synthesizeVoiceFree(text);
  }
}

// Streaming TTS — calls onChunk for each audio buffer chunk
export async function synthesizeVoiceStream(
  text: string,
  onChunk: (chunk: Buffer) => void,
): Promise<boolean> {
  const { model_id, language_code } = pickTTSModel(text);
  const voiceId = pickVoiceId(text);
  try {
    const response = await axios.post(
      // optimize_streaming_latency=3 → premier chunk audio plus rapide (moins d'attente perçue)
      `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}/stream?optimize_streaming_latency=3`,
      {
        text: cleanTextForTTS(text),
        model_id,
        language_code,
        voice_settings: EL_VOICE_SETTINGS,
        output_format: 'mp3_44100_128',
      },
      {
        headers: { 'xi-api-key': env.ELEVENLABS_API_KEY, 'Content-Type': 'application/json', 'Accept': 'audio/mpeg' },
        responseType: 'stream',
        timeout:      25_000,
      },
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const stream = response.data as any;
    await new Promise<void>((resolve, reject) => {
      stream.on('data', (chunk: Buffer) => onChunk(chunk));
      stream.on('end', resolve);
      stream.on('error', reject);
    });
    return true;
  } catch (err) {
    console.error('[elevenlabs] streaming TTS failed:', err instanceof Error ? err.message : String(err));
    noteFailure('elevenlabs', err);
    // Secours gratuits : Gemini TTS (WAV) → voix Google sans clé (MP3), en un seul chunk (decodeAudioData lit les deux)
    const audio = (await synthesizeVoiceGemini(text)) ?? (await synthesizeVoiceFree(text));
    if (audio) { onChunk(audio); return true; }
    return false;
  }
}

export async function synthesizeAndSend(text: string, sessionId: string): Promise<void> {
  const audioBuffer = await synthesizeVoice(text);

  if (audioBuffer) {
    const base64 = audioBuffer.toString('base64');
    _io?.emit(SOCKET_EVENTS.AUDIO, { sessionId, audio: base64, mimeType: 'audio/mpeg' });

    await supabase.from('conversations').insert({
      session_id: sessionId,
      role:       'assistant',
      content:    text,
      metadata:   { has_audio: true },
    });
  } else {
    // Fallback: send text only, client uses iOS TTS
    _io?.emit(SOCKET_EVENTS.RESPONSE, { sessionId, text, fallback: true });
  }
}

// ── General dispatcher ────────────────────────────────────────

export async function dispatch(
  channel: 'pushover' | 'socket' | 'email',
  title:   string,
  message: string,
  payload: Record<string, unknown> = {},
): Promise<void> {
  const { error } = await supabase.from('notifications').insert({
    type:    payload['type'] ?? 'general',
    channel,
    title,
    message,
    payload,
    status: 'pending',
  });

  if (error) console.error('[dispatcher] Failed to insert notification:', error.message);

  if (channel === 'socket') {
    _io?.emit(SOCKET_EVENTS.RESPONSE, { title, message, ...payload });
  }
}
