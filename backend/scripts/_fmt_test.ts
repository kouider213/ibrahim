import { writeScript } from '../src/marketing/pub-mg.js';
(async () => {
  for (const [format, idea] of [['histoire', 'Il rentre pour les vacances, il réserve sur le site, confirmé sur WhatsApp'], ]) {
    const { script, fmt } = await writeScript({ idea, pub_format: format });
    console.log(`\n##### ${fmt.id} — ${script.title} (${script.scenes.length} scènes)`);
    for (const s of script.scenes) console.log(` ${s.type}${s['mode'] ? '/' + s['mode'] : ''}${s['clip'] ? '/' + s['clip'] : ''}: ${s.say}`, s['msgs'] ? JSON.stringify(s['msgs']) : '', s['query'] ? `[${s['query']}]` : '');
  }
  process.exit(0);
})();
