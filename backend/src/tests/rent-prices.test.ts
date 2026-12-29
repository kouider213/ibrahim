// 29/12 : prix dits aux clients = prix du site ; voiture nommée → son prix. npx tsx src/tests/rent-prices.test.ts
import { ASKS_CHEAPEST, cheapestLine, namedRates, priceLine, setRates } from '../integrations/rent-prices.js';
let ko = 0; const eq = (n: string, a: unknown, b: unknown) => { if (a !== b) { ko++; console.log(`KO ${n} :\n  ${String(a)}\n  au lieu de\n  ${String(b)}`); } };
const n = (t: string) => namedRates(t).map(r => r.name).join(', ');
eq('base muette', priceLine('fr', 'une clio'), 'Nos prix vont de 25 € à 55 € par jour selon la voiture.');
setRates(([['i10', 25], ['Clio campus', 25], ['Clio 4 Essence', 26], ['Clio 4 Diesel', 35], ['Fiat 500', 35], ['Fiat 500 X', 45], ['Renault Duster', 45], ['Dacia Duster', 50], ['Creta', 45], ['Clio 5 diesel', 45], ['Clio 5 Alpine', 50], ['Mercedes CLS — Mariage', 60], ['Jumpy 9 Places', 55]] as Array<[string, number]>).map(([name, price]) => ({ name, price })));
eq('moins chère', cheapestLine('fr', 'pour 7 jours'), 'Notre prix le plus bas est de 25 € par jour, soit 175 € pour 7 jours.'); eq('moins chère sans durée', cheapestLine('fr', ''), 'Notre prix le plus bas est de 25 € par jour.');
eq('demande le moins cher', ['combien la moins chère ?', 'c est quoi le prix le plus bas', 'cheapest car?', 'chhal arkhass loto', 'أرخص سيارة'].every(t => ASKS_CHEAPEST.test(t)), true); eq('pas une demande', ['je suis là bas', 'on arrive la bas le 5', 'une clio'].some(t => ASKS_CHEAPEST.test(t)), false);
eq('clio 5', n('Salam, clio 5 du 14 au 18 janvier, 41 ans'), 'Clio 5 diesel, Clio 5 Alpine'); eq('clio5', n('dispo clio5 ?'), 'Clio 5 diesel, Clio 5 Alpine'); eq('alpine', n('la Clio 5 Alpine svp'), 'Clio 5 Alpine');
eq('clio 4 diesel', n('clio 4 diesel'), 'Clio 4 Diesel'); eq('clio 3 : on ne l\'a pas', n('une clio 3'), ''); eq('date après le nom', namedRates('une clio 14 au 18 janvier').length, 5); eq('date sans au', namedRates('clio 14 janvier').length, 5);
eq('duster', n('un duster'), 'Renault Duster, Dacia Duster'); eq('dacia', n('dacia duster'), 'Dacia Duster'); eq('fiat 500x', n('Fiat 500x'), 'Fiat 500 X'); eq('mot seul', n('budget 500 euros'), ''); eq('i10', n('i10 dispo'), 'i10'); eq('arabe', n('شحال كليو 5'), 'Clio 5 diesel, Clio 5 Alpine');
eq('rien nommé', n('une voiture automatique du 5 au 12'), ''); eq('cls', n('mercedes pour un mariage, la CLS'), 'Mercedes CLS — Mariage');
eq('phrase 2', priceLine('fr', 'clio 5'), 'Pour info, Clio 5 diesel à 45 € et Clio 5 Alpine à 50 € par jour.'); eq('phrase 1', priceLine('fr', 'la creta'), 'Pour info, Creta à 45 € par jour.');
eq('modèle', priceLine('fr', 'une clio'), 'Pour info, Clio entre 25 € et 50 € par jour selon le modèle.'); eq('fourchette', priceLine('fr'), 'Nos prix vont de 25 € à 60 € par jour selon la voiture.');
eq('anglais', priceLine('en', 'a Creta'), 'For information, Creta at 45 € per day.'); eq('darija', priceLine('darija_latin', 'creta'), 'Bach tkoun 3la bal, Creta b 45 € f nhar.');
console.log(ko ? `${ko} erreur(s)` : 'OK rent-prices'); process.exit(ko ? 1 : 0);
