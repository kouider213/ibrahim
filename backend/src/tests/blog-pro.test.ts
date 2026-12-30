import assert from 'node:assert/strict';
import { checks, topicIdeas } from '../integrations/blog-pro.js';
const good = checks({ title_fr: 'Louer une voiture à Oran : le guide complet', excerpt_fr: 'x'.repeat(120), body_fr: '<h2>a</h2><h2>b</h2><h2>c</h2><ul><li>x</li></ul>' + 'mot '.repeat(460) + 'écrivez-nous sur WhatsApp', cover_url: 'https://x/y.jpg' });
assert.equal(good.score, 100, JSON.stringify(good.list.filter(c => !c.ok)));
const bad = checks({ title_fr: 'Test', excerpt_fr: '', body_fr: '<p>court</p>', cover_url: null }); assert.equal(bad.score, 0); assert.equal(bad.words, 1);
const q = [{ key: 'location voiture aeroport oran', impressions: 40, position: 9 }, { key: 'fik conciergerie', impressions: 90, position: 8 }, { key: 'siege bebe', impressions: 50, position: 6 }];
const ideas = topicIdeas([{ title_fr: 'Le siège bébé en Algérie' }, { title_fr: 'Plages près d’Oran' }], q);
assert.equal(ideas[0]!.google, true); assert.match(ideas[0]!.topic, /aeroport/); assert.ok(!ideas.some(i => /siege|fik|Plages/.test(i.topic))); assert.ok(ideas.length <= 6);
console.log('✅ blog-pro');
