"""File d'attente des pubs : .venv/bin/python test_pubs_attente.py (aucun réseau)."""
import json, subprocess, tempfile
from pathlib import Path
import mypub as q

T = Path(tempfile.mkdtemp()); B = T / 'file'


def vid(name: str, h: int, vol: float = 0.05) -> str:
    p = T / name
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', f'color=red:s={h * 9 // 16 // 2 * 2}x{h}:d=2', '-f', 'lavfi', '-i', f'sine=440:d=2,volume={vol}',
                    '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest', str(p)], check=True)
    return str(p)


F = {'id': 'j31', 'title': 'Cet été', 'at': '2027-01-31T19:30:00.000Z'}
# 1. même pub envoyée 2 fois : une seule dans la file, la meilleure image, la consigne gardée
assert q.queue_add(vid('a.mp4', 848), {'film': F, 'caption': 'Ma pub'}, B)
assert q.queue_add(vid('b.mp4', 1920), {'film': F, 'caption': ''}, B)
assert not q.queue_add(vid('c.mp4', 848), {'film': F}, B)
assert len(list(B.glob('*.mp4'))) == 1 and not (T / 'c.mp4').exists()
mp4, m = q.queue_next(B)
assert m['height'] == 1920 and m['caption'] == 'Ma pub' and m['tries'] == 1
# 2. coupure en plein travail : la pub est toujours là, l'essai est compté
assert q.queue_next(B)[1]['tries'] == 2
# 3. deux pubs inconnues ne se remplacent jamais ; ordre d'arrivée respecté
q.queue_add(vid('d.mp4', 848), {'film': None}, B); q.queue_add(vid('e.mp4', 848), {'film': None}, B)
assert len(list(B.glob('*.mp4'))) == 3 and q.queue_next(B)[0] == mp4
# 4. échec : mise de côté, jamais effacée ; finie : retirée
kept = q.queue_fail(mp4); assert kept.exists() and q.queue_next(B)[0] != mp4
q.queue_done(q.queue_next(B)[0]); assert len(list(B.glob('*.mp4'))) == 1
# 5. vidéo déjà en HD mais son trop bas : image intacte, son remonté
p = vid('hd.mp4', 1080, 1); out = q.mypub_hd(p)
assert out and q._height(out) == 1080 and q.loud_gain(out) < q.loud_gain(p) - 1, (out, q.loud_gain(p))
# 6. bilan
ok = lambda n, t: {'text': f"📅 « {t} »\n⏰ C'est validé : je publie « {t} » sur ton TikTok mercredi {n} janvier à 20:30, et je te préviens", 'film': {'at': f'2027-01-{n}T19:30:00.000Z'}, 'title': t}
r = q.recap([ok(31, 'Été'), ok(20, 'Yeux'), {'text': '⛔ doublon', 'title': 'X', 'film': None}])
assert r.index('mer. 20 janvier : Yeux') < r.index('dim. 31 janvier : Été') < r.index('« X » : ⛔') and 'Tes 2 pubs' in r, r
assert q.recap([ok(20, 'Seule')]).startswith('📅')
print('✅ file des pubs : 6/6')
