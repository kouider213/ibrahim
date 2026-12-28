/** 28/12 : réponses TikTok de secours (sans cerveau, sans base). npx tsx src/tests/tiktok-reponses.test.ts */
import assert from 'node:assert/strict';
import { ttSafe, ttDraft } from '../integrations/tiktok-web.js';
void (async () => {
const c = (text: string) => ({ kind: 'comment' as const, name: 'Client Démo', text, video: 'x' });
assert.match(await ttSafe(c('Prix svp') as never), /message privé ou sur WhatsApp/);
assert.match(await ttSafe(c('شحال الكراء') as never), /[؀-ۿ]/);
assert.match(await ttSafe(c('Mdrr arnaque') as never), /Hay Badr/);
assert.match(await ttSafe({ ...c('Bonjour, je veux louer une voiture'), kind: 'dm' } as never), /dates/);
assert.match(await ttSafe({ ...c('Je veux ramener une voiture de France'), kind: 'dm' } as never), /^Bon(?:jour|soir), ici FIK/);
assert.match(await ttDraft({ ...c('Vous êtes un robot ?'), kind: 'dm' } as never), /automatiques.*équipe/);
console.log('✅ tiktok-reponses'); process.exit(0);
})();
