import json, os, sys, subprocess, unicodedata
ad = sys.argv[1]; D = ad + '/'
cfg = json.load(open(D + 'cfg.json')); W = json.load(open(D + 'vo/vo_words.json'))
norm = lambda s: ''.join(c for c in unicodedata.normalize('NFD', s.lower()) if unicodedata.category(c) != 'Mn' and c.isalnum())   # 01/12 : « c'est » = « cest »
end = lambda k: W[k]['words'][-1]['t'] + W[k]['words'][-1]['d']
S, B, CT, t = {}, {}, {}, 0.0
for i, sc in enumerate(cfg['scenes']):
    k = sc['k']; lead = 0.25 if i == 0 else 0.15; tail = 1.15 if sc['type'] == 'cta' else (0.6 if sc['type'] in ('site', 'urg') else 0.35)
    d = max(lead + end(k) + tail, 2.7 if i == 0 else (5.5 if sc['type'] == 'site' else sc.get('mind', 0)))
    S[k] = round(t + lead, 3); B[k] = [round(t, 3), round(t + d, 3)]; t += d
    cues = list(sc.get('cues', [])) + [r[1] for r in sc.get('rows', [])] + [s[0] for s in sc.get('seq', [])] + ([sc['badge'][1]] if isinstance(sc.get('badge'), list) else []) + ([sc['wa']] if sc.get('wa') else []) + ([sc['stamp'][1]] if sc.get('stamp') else []) + [x[0] for x in sc.get('shots', [])[1:]]
    cues += [sc[f] for f in ('ncue', 'type0', 'type1', 'rcue') if sc.get(f)] + [m[2] for m in sc.get('msgs', [])] + [x[0] for x in sc.get('taps', [])]
    CT[k] = {}
    for c in cues:
        idx = next((j for j, w in enumerate(W[k]['words']) if norm(c) in norm(w['w'])), None)
        if idx is None: sys.exit(f'cue not found {k}:{c}')
        CT[k][c] = round(S[k] + W[k]['words'][idx]['t'], 3)
END = round(t, 3)
SN = {c: len(os.listdir('seq/' + c)) for c in sorted(set(['home', 'list', 'dates', 'form'] + [x['clip'] for x in cfg['scenes'] if x.get('clip')] + [v for x in cfg['scenes'] for v in [y[1] for y in x.get('shots', [])] + [x.get('fond') or 'p:'] if v[1] != ':']))}
# Voitures montrées dans la pub d'abord (l'urgence en affiche 4), complétées par le reste des photos présentes
USED = [x['bg'][4:] for x in cfg['scenes'] if str(x.get('bg', '')).startswith('car:')] + [r[1] for x in cfg['scenes'] for r in x.get('seq', [])] + [y for x in cfg['scenes'] for y in ([x['a'][0], x['b'][0]] if x['type'] == 'duel' else [x['car']] if x['type'] in ('devine', 'mythe') and x.get('car') else x.get('cars', []))]
HAVE = sorted(f[:-4] for f in os.listdir('cars') if f.endswith('.jpg') and not f.startswith('.'))
FLEET = list(dict.fromkeys([c for c in USED if c in HAVE] + HAVE))
if not any(x['type'] == 'urg' for x in cfg['scenes']): FLEET = FLEET[:max(1, len({c for c in USED if c in HAVE}))]
C = {'W': W, 'S': S, 'B': B, 'CT': CT, 'SN': SN, 'HOOKN': len(os.listdir('seq/hook')), 'end': END, 'scenes': cfg['scenes'], 'fleet': FLEET, 'trans': cfg.get('trans', 'lame')}
open(ad + '_built.html', 'w').write(open('engine.html').read().replace('__CFG__', json.dumps(C, ensure_ascii=False)))
json.dump({'S': S, 'B': B, 'CT': CT, 'end': END}, open(D + 'timeline.json', 'w'))
print(ad, 'duree', END, {k: B[k] for k in B})
# --- audio : evenements sfx
ev = [('impact', 0.0, 1.0)]
for i, sc in enumerate(cfg['scenes']):
    k = sc['k']; a = B[k][0]; c = CT[k]
    if i and not sc.get('nocut'): ev.append(('whoosh', a - 0.3, 0.9))
    ty = sc['type']
    if ty == 'hook': ev.append(('pop', c[sc['cues'][1]] - 0.1, 0.8))
    if ty == 'strike': ev += [('pop', c[r[1]] - 0.15, 0.9) for r in sc['rows']]
    if ty == 'check': ev += [('pop', c[r[1]] - 0.12, 0.9) for r in sc['rows']]
    if ty == 'cars': ev += [('tick', c[s[0]] - 0.1, 1.0) for s in sc['seq']]
    if ty == 'photo' and isinstance(sc.get('badge'), list): ev.append(('pop', c[sc['badge'][1]] - 0.1, 0.8))
    if ty == 'logo': ev.append(('pop', a + 0.05, 0.7))
    if ty == 'site': ev.append(('impact', a - 0.05, 0.5)); ev += [('pop', c[sc['wa']] - 0.2, 1.0), ('pop', c[sc['wa']] + 0.4, 0.9)] if sc.get('wa') else []
    if ty == 'urg': ev += [('stamp', c[x] - 0.05, 1.0) for x in sc['cues']] + [('stamp', c[sc['cues'][2]] + 0.45, 0.8)]
    if ty == 'duel': ev += [('pop', c[sc['cues'][0]], 0.8), ('riser', c[sc['cues'][1]] - 0.6, 0.6), ('impact', c[sc['cues'][1]] - 0.05, 0.8)]
    if ty == 'devine': ev += [('tick', a + j * (c[sc['cues'][0]] - a) / 3, 1.2) for j in range(3)] + [('riser', c[sc['cues'][0]] - 0.7, 0.7), ('impact', c[sc['cues'][0]] - 0.1, 0.9), ('ding', c[sc['cues'][0]], 1.0)]
    if ty == 'mythe': ev += [('riser', c[sc['cues'][0]] - 0.65, 0.6), ('stamp', c[sc['cues'][0]] - 0.05, 1.0)] + ([('ding', c[sc['cues'][0]], 0.9)] if sc.get('verdict') == 'vrai' else [])
    if ty == 'cta': ev.append(('impact', a - 0.05, 1.0))
    if ty == 'voile': ev += [('pop', c[sc['cues'][1]] - 0.05, 0.9)]
    if ty == 'film': ev += [('pop', c[x[0]] - 0.1, 0.8) for x in sc['shots'][1:]]
    if ty in ('dossier', 'barres'): ev += [('pop', c[r[1]] - 0.12, 0.9) for r in sc['rows']]
    if ty == 'dossier' and sc.get('stamp'): ev.append(('stamp', c[sc['stamp'][1]] - 0.05, 1.0))
    if ty in ('poles', 'service', 'billet'): ev += [('pop', c[r[1]] - 0.12, 0.9) for r in sc['rows']]
    if ty == 'pov':
        if sc.get('ncue'): ev.append(('tick', c[sc['ncue']] - 0.1, 1.3))
        ev += [('tick', c[x[0]], 1.0) for x in sc.get('taps', [])]
        ev += [('pop', c[m[2]] - 0.1, 0.9) for m in sc.get('msgs', [])]
        if sc.get('type0'):
            t0, t1 = c[sc['type0']], c[sc['type1']]; n = int((t1 - t0) / 0.09)
            ev += [('tick', t0 + i * 0.09, 0.35) for i in range(n)]
def mix(out, music):
    keys = [s['k'] for s in cfg['scenes']]
    inputs = ['-i', cfg['music']] if music else ['-f', 'lavfi', '-t', '1', '-i', 'anullsrc=r=48000:cl=stereo']
    for k in keys: inputs += ['-i', f'{D}vo/vo_{k}.mp3']
    for e in ev: inputs += ['-i', f'sfx/{e[0]}.wav']
    f = []; vo = []
    for j, k in enumerate(keys):
        d = int(S[k] * 1000); f.append(f'[{j+1}]aresample=48000,aformat=channel_layouts=stereo,adelay={d}|{d},volume=1.75[v{j}]'); vo.append(f'[v{j}]')
    n = len(keys) + 1
    f.append(''.join(vo) + f'amix=inputs={len(vo)}:normalize=0:duration=longest,apad=whole_dur={END},asplit=2[vo][sc]')
    sx = []
    for j, (nm, tt, g) in enumerate(ev):
        d = max(0, int(tt * 1000)); f.append(f'[{j+n}]aresample=48000,aformat=channel_layouts=stereo,adelay={d}|{d},volume={g*0.55}[s{j}]'); sx.append(f'[s{j}]')
    f.append(''.join(sx) + f'amix=inputs={len(sx)}:normalize=0:duration=longest,apad=whole_dur={END}[sfx]')
    if music:
        f.append(f'[0]aresample=48000,aformat=channel_layouts=stereo,atrim=0:{END},volume=0.42,afade=t=in:d=0.3,afade=t=out:st={END-1.4}:d=1.4[mu]')
        f.append('[mu][sc]sidechaincompress=threshold=0.04:ratio=6:attack=15:release=350[mud]')
        f.append(f'[vo][mud][sfx]amix=inputs=3:normalize=0:duration=first,atrim=0:{END},alimiter=limit=0.95[out]')
    else:
        f += ['[sc]anullsink', '[0]anullsink', f'[vo][sfx]amix=inputs=2:normalize=0:duration=first,atrim=0:{END},alimiter=limit=0.95[out]']
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', *inputs, '-filter_complex', ';'.join(f), '-map', '[out]', '-c:a', 'pcm_s16le', D + out], check=True)
if len(sys.argv) > 2 and sys.argv[2] == 'mix':
    mix('mix.wav', True); mix('mix_nm.wav', False); print('mix ok', len(ev))
