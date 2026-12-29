"""Assemble un épisode de Zitoun : python3 zitoun/montage.py ep1 [t1,t2 = images test]
clips/v<k>.mp4 (Wan) + vo/ (Rémy) + film.html (ligne Europe → Oran, tampons, texte) → pub.mp4 et pub_sans_musique.mp4"""
import json,subprocess,sys,re,os,shutil,wave
from pathlib import Path
H=Path(__file__).resolve().parent; P=H.parent; d=H/sys.argv[1]; test=sys.argv[2] if len(sys.argv)>2 else None
sys.path.insert(0,str(P)); import make
ff=lambda *a:subprocess.run(['ffmpeg','-v','error','-y',*map(str,a)],check=True)
dur=lambda f:float(subprocess.run(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',str(f)],capture_output=True,text=True).stdout)
sc=json.loads((d/'scenes.json').read_text()); W=json.loads((d/'vo/vo_words.json').read_text()); ex=json.loads((d/'habillage.json').read_text())
GAP=.16; t=0; st=[]
for i,s in enumerate(sc):
    lead=.05 if i==0 else .1; st.append((t,lead)); vd=W[s['k']]['words'][-1]; t+=lead+vd['t']+vd['d']+GAP+s.get('tenir',0)+(.75 if i==len(sc)-1 else 0)
end=round(t,2); norm=make.norm
def at(k,word):
    i=[s['k'] for s in sc].index(k); w=next(w for w in W[k]['words'] if norm(word) in norm(w['w'])); return st[i][0]+st[i][1]+w['t']
caps=[]
for i,s in enumerate(sc):
    g=[]; o=st[i][0]+st[i][1]; ws=[dict(w=x['w'].upper(),t=round(o+x['t'],3),e=o+x['t']+x['d'],raw=x['w']) for x in W[s['k']]['words']]
    # sigle du site écrit comme il se tape
    out=[];j=0
    while j<len(ws):
        if [norm(x['raw']) for x in ws[j:j+4]]==['fik','conciergerie','point','com']: out.append(dict(w='FIKCONCIERGERIE.COM',t=ws[j]['t'],e=ws[j+3]['e'],raw='x.')); j+=4
        elif [norm(x['raw']) for x in ws[j:j+3]]==['moins','cinquante','pour']: out.append(dict(w='−50 %',t=ws[j]['t'],e=ws[j+3]['e'],raw='x')); j+=4
        else: out.append(ws[j]); j+=1
    # sous-titres coupés au sens (habillage.json « caps » : « a | b »), jamais au milieu d'une phrase
    cut=ex.get('caps',{}).get(s['k'])
    if cut:
        parts=[p.split() for p in cut.split('|')]; assert sum(map(len,parts))==len(out),(s['k'],[x['w'] for x in out])
        j=0
        for p in parts: caps.append([{**x,'w':w.replace('_',' ').upper()} for x,w in zip(out[j:j+len(p)],p)]); j+=len(p)
        continue
    for x in out:
        g.append(x)
        if re.search(r'[.!?…]$',x['raw']) or len(g)==4 or sum(len(y['w']) for y in g)>=19: caps.append(g); g=[]
    if g: caps.append(g)
C=[{'a':g[0]['t']-.05,'w':[{'w':x['w'],'t':x['t']} for x in g]} for g in caps]; C[0]['a']=0
for i,c in enumerate(C): c['b']=C[i+1]['a'] if i+1<len(C) else end
scenes=[a for a,_ in st]
stamps=[]
for s in ex['stamps']:
    a=at(s['k'],s['mot']); i=[x['k'] for x in sc].index(s['k']); stamps.append({**s,'a':round(a,3),'b':(scenes[i+1] if i+1<len(scenes) else at(s['k'],s['fin']) if s.get('fin') else end)})
fin={**ex['fin'],'a':round(at(sc[-1]['k'],ex['fin']['mot']),3)}
# 1. images : chaque plan étiré à la durée de sa scène, 30 i/s fluides
F=d/'f'; shutil.rmtree(F,ignore_errors=True); F.mkdir()
def plan(i):
    k=sc[i]['k']; L=(scenes[i+1] if i+1<len(scenes) else end)-scenes[i]; src=d/f'clips/v{k}.mp4'; D=dur(src)-.07; r=max(1.0,L/D) if L>D else max(.72,L/D)
    ff('-i',src,'-an','-vf',f'setpts=PTS*{r:.4f},minterpolate=fps=30:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1,scale=1080:1920:force_original_aspect_ratio=increase:flags=lanczos,crop=1080:1920,eq=contrast=1.04:saturation=1.07,unsharp=5:5:0.35,tpad=stop_mode=clone:stop_duration=1','-t',f'{L+.05:.3f}','-c:v','libx264','-preset','veryfast','-crf','14',d/f'clips/p{k}.mp4')
from concurrent.futures import ThreadPoolExecutor as TP
if not all((d/f"clips/p{s['k']}.mp4").exists() for s in sc) or '--clips' in sys.argv:
    with TP(2) as x: list(x.map(plan,range(len(sc))))
n=0
for i,s in enumerate(sc):
    a=round(scenes[i]*30); b=round((scenes[i+1] if i+1<len(scenes) else end)*30)
    ff('-i',d/f"clips/p{s['k']}.mp4",'-frames:v',b-a,'-q:v','2','-start_number',a+1,F/'%05d.jpg'); n=b
have=sorted(F.glob('*.jpg')); last=None
for j in range(1,n+1):
    f=F/f'{j:05d}.jpg'
    if f.exists(): last=f
    elif last: shutil.copy(last,f)
T={'dir':'file://'+str(F),'frames':n,'arrive':scenes[-1]+.4,'caps':C,'stamps':stamps,'scenes':scenes,'fin':fin}
(P/f'zit_{d.name}_built.html').write_text((H/'film.html').read_text().replace('__T__',json.dumps(T,ensure_ascii=False)))
env={**os.environ,'HTML':f'zit_{d.name}_built.html'}
if test:
    env['OUT']=str(d/'test'); r=subprocess.run(['node','render.cjs',str(end),test if test!='--clips' else '1'],cwd=P,env=env,capture_output=True,text=True); print(end,r.stdout[-300:],r.stderr[-300:]); sys.exit()
shutil.rmtree(d/'out',ignore_errors=True); env['OUT']=str(d/'out')
# rendu en 2 moitiés en même temps
half=n//2
a=subprocess.Popen(['nice','-n','15','node','render.cjs',str(half/30)],cwd=P,env=env,stdout=subprocess.DEVNULL); b=subprocess.Popen(['nice','-n','15','node','render.cjs',str(n/30)],cwd=P,env={**env,'START':str(half)},stdout=subprocess.DEVNULL); a.wait(); b.wait()
assert len(list((d/'out').glob('*.jpg')))==n,(len(list((d/'out').glob('*.jpg'))),n)
# 2. son : voix + coups de tampon + souffle aux changements (+ musique douce)
inp=[];fl=[]
def add(f,t,v): inp.extend(['-i',str(f)]); j=len(inp)//2-1; ms=max(0,int(t*1000)); fl.append(f'[{j}:a]aresample=48000,aformat=channel_layouts=stereo,adelay={ms}|{ms},volume={v}[a{j}]')
for i,s in enumerate(sc): add(d/f"vo/vo_{s['k']}.mp3",st[i][0]+st[i][1],1)
for s in stamps: add(P/'sfx/stamp.wav',s['a']+.1,.55)
for x in scenes[1:]: add(P/'sfx/whoosh.wav',x-.12,.22)
add(P/'sfx/ding.wav',fin['a'],.35)
m=len(fl); mix=lambda k:';'.join(fl)+';'+''.join(f'[a{j}]' for j in range(k))+f'amix=inputs={k}:normalize=0,apad,atrim=0:{end}'
ff(*inp,'-filter_complex',mix(m)+'[o]','-map','[o]',d/'mix_nm.wav')
ff('-i',d/'mix_nm.wav','-stream_loop','-1','-i',P/ex['musique'],'-filter_complex',f'[0:a]asplit[v][k];[1:a]aresample=48000,volume=.3,atrim=0:{end},afade=t=out:st={end-.6:.2f}:d=0.6[m];[m][k]sidechaincompress=threshold=.03:ratio=5:attack=20:release=260[mm];[v][mm]amix=inputs=2:normalize=0[o]','-map','[o]',d/'mix.wav')
make.encode('nm',d,'mix_nm.wav',d/'pub_sans_musique.mp4',False); make.encode('m',d,'mix.wav',d/'pub.mp4',True)
shutil.rmtree(d/'out'); shutil.rmtree(F); (P/f'zit_{d.name}_built.html').unlink(); print('OK',end,dur(d/'pub.mp4'))
