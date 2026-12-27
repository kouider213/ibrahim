// 27/12 : réservations des logements. Données inventées. npx tsx src/tests/stays.test.ts (STAYS_SITE = copie locale pour le parcours complet)
import { addMonths, freeGaps, pickStay, type Stay } from '../integrations/stays.js';
let ko = 0;
const eq = (n: string, a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) { ko++; console.log(`KO ${n} : ${JSON.stringify(a)} au lieu de ${JSON.stringify(b)}`); } };
eq('31 janvier + 1 mois', addMonths('2027-01-31', 1), '2027-02-28'); eq('6 mois', addMonths('2027-09-05', 6), '2028-03-05');
eq('trous', freeGaps([{ from: '2027-01-10', to: '2027-01-15' }, { from: '2027-01-12', to: '2027-01-20' }], '2027-01-01', 30), [{ from: '2027-01-01', to: '2027-01-10' }, { from: '2027-01-20', to: '2027-01-31' }]);
eq('tout libre', freeGaps([], '2027-01-01', 10), [{ from: '2027-01-01', to: '2027-01-11' }]); eq('rien de libre', freeGaps([{ from: '2026-12-01', to: '2027-06-01' }], '2027-01-01', 30), []);
const S = (id: string, name: string | null, status: Stay['status'], p = 'a') => ({ id: id.padEnd(36, '0'), property_id: p, title: 'Studio', name, status, status_fr: '', from: '2027-01-10', to: '2027-01-15', length: '5 nuits' }) as Stay;
const L = [S('aaaa1111', 'Samir Essai', 'PENDING'), S('bbbb2222', 'Nadia Essai', 'PENDING'), S('cccc3333', null, 'BLOCKED', 'b')];
const id = (x: Stay | string) => (typeof x === 'string' ? x.slice(0, 1) : x.id.slice(0, 4));
eq('par client', id(pickStay(L, { client: 'samir' }, ['PENDING'])), 'aaaa'); eq('plusieurs', id(pickStay(L, {}, ['PENDING'])), '❓'); eq('inconnu', id(pickStay(L, { client: 'karima' }, ['PENDING'])), '❌');
eq('par numéro', id(pickStay(L, { ref: '#BBBB2222' }, ['PENDING'])), 'bbbb'); eq('débloquer', id(pickStay(L, { property: 'b' }, ['CONFIRMED', 'BLOCKED'])), 'cccc');
console.log(ko ? `❌ ${ko} KO` : '✅ logements : tout passe'); process.exit(ko ? 1 : 0);
