// 27/12 : une question de droit part toujours d'une vraie recherche (npx tsx --env-file ../.env src/tests/legal-question.test.ts)
import assert from 'node:assert/strict';
import { isLegalQuestion } from '../integrations/world-facts.js';
for (const t of ["mon patron peut m'obliger a travailler le dimanche ?", "est-ce que j'ai le droit de refuser des heures sup ?", "c'est légal de payer en cash ?", "combien de préavis si je démissionne ?", "ils peuvent me licencier si je suis malade ?", "les jours fériés sont payés double ?", "je suis obligé de donner un certificat médical ?", "quels sont mes droits si on me change d'horaire ?"]) assert.ok(isLegalQuestion(t), t);
for (const t of ["tourne à droite ou à gauche ?", "je tire tout droit ?", "mon bras droit est plus faible, je fais quoi ?", "combien j'ai vendu aujourd'hui ?", "je travaille à quelle heure demain ?", "c'est quand mes congés ?", "la Clio est louée ?", "est-ce que je peux manger des dattes ?"]) assert.ok(!isLegalQuestion(t), t);
console.log('✅ legal-question'); process.exit(0);
