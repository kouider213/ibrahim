/**
 * Choix du modèle Gemini Live (voix native, gratuit) : pris dans la liste de Google, gardé 6 h.
 * 20/12 (veille hebdo) : gemini-live-1 (sorti le 16/12) passe en 1er pour les APPELS. Testé avec la vraie config d'appel (consignes + 48 outils,
 * 25 phrases) contre gemini-3.8-live : 1er mot 0,8 s au lieu de 2,2 s quand il doit vérifier (il dit « je regarde » au lieu de se
 * taire), vraie darija, 0 coupure. Il n'est PAS dans la liste des modèles de Google → demandé par son nom ; s'il refuse, le service
 * d'appels redemande avec `avoid` et retombe sur 3.8-live. Quota gratuit 20/jour : la lecture de textes (mode read) et le PC restent sur 3.8.
 */
export const CALL_MODEL = 'models/gemini-live-1';
let geminiLiveModel: { name: string; at: number } | null = null;
// Modèle qui a planté en plein appel (1011 « Internal error », 1008 « entity not found ») : écarté 1 h
// (30/10 : native-audio-latest coupé 2× par appel, 3 appels de suite → « il me comprend pas au téléphone »)
const liveAvoid = new Map<string, number>();
const liveList: string[] = [];
export async function pickGeminiLiveModel(key: string, avoid?: string, forCall = false): Promise<string> {
  if (avoid && avoid.startsWith('models/')) {
    liveAvoid.set(avoid, Date.now() + 3600_000);
    if (geminiLiveModel?.name === avoid) geminiLiveModel = null;
  }
  const ok = (n: string) => (liveAvoid.get(n) ?? 0) < Date.now();
  if (forCall && ok(CALL_MODEL)) return CALL_MODEL;
  if (geminiLiveModel && ok(geminiLiveModel.name) && Date.now() - geminiLiveModel.at < 6 * 3600_000) return geminiLiveModel.name;
  if (liveList.length && liveList.some(ok) && geminiLiveModel) {   // liste déjà connue : le suivant non écarté
    const name = liveList.find(ok)!;
    console.log(`[call] Gemini Live : ${avoid ?? '?'} écarté → ${name}`);
    geminiLiveModel = { name, at: Date.now() };
    return name;
  }
  let name = 'models/gemini-2.5-flash-native-audio-preview-09-2025';
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000&key=${key}`);
    const { models = [] } = await r.json() as { models?: Array<{ name: string; supportedGenerationMethods?: string[] }> };
    const live = models.filter(m => m.supportedGenerationMethods?.includes('bidiGenerateContent')).map(m => m.name);
    // 31/10 : les 2.5 native-audio coupent (1011) presque à chaque appel + 1-2,7 s de latence → « il bug, il m'entend pas ».
    // Testé le même jour avec la vraie config (consignes + 44 outils) : gemini-3.8-live et 3.1-flash-live = 0 coupure, ~0,9 s.
    // 13/12 : gemini-4-live testé avec la vraie config sur ses vocaux : pas plus rapide (0,6-1,2 s), répète sa réponse et programme un
    // appel « dans 30 min » sans qu'il ait donné d'heure (3 fois sur 3) → seulement en 3e secours, devant les 2.5 qui coupent.
    const gen = (n: string) => n.includes('3.8-live') ? 0 : n.includes('3.1-flash-live') ? 1 : n.endsWith('gemini-4-live') ? 2 : n.includes('native-audio') ? 5 : 9;
    const rank = (n: string) => gen(n) * 10 + (n.includes('preview') ? 1 : 0) + (n.includes('lite') ? 2 : 0);
    // que les modèles conversation voix (pas transcribe / translate / robotics / extended-thinking trop lent) ; « -latest » en dernier
    const voice = live.filter(n => gen(n) < 9 && !/transcribe|translate|robotics|thinking/.test(n));
    voice.sort((a, b) => (a.includes('latest') ? 1 : 0) - (b.includes('latest') ? 1 : 0) || rank(a) - rank(b) || b.localeCompare(a));
    liveList.splice(0, liveList.length, ...voice);
    const pick = voice.find(ok) ?? live.find(ok);
    if (pick) name = pick;
    console.log('[call] Gemini Live modèles:', live.slice(0, 6).join(', '));
  } catch (err) {
    console.warn('[call] liste modèles Gemini:', err instanceof Error ? err.message : String(err));
  }
  geminiLiveModel = { name, at: Date.now() };
  return name;
}
