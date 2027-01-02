#!/usr/bin/env python3
"""30/12/2026 Kouider : « la voix 1 est parfaite, je veux que Dzaryx utilise le même style pour les prochaines pubs ».
Style « film » : appelé par pubmg/make.py à la place de l'ancien moteur (qui reste en secours).
  fabrique(job, dossier) → (pub avec musique, pub sans musique, voix)
Script du cerveau (say par scène) → plan d'images (Gemini gratuit, sinon mots-clés) → voix Algieba en UN appel → découpe → film."""
import json,os,re,subprocess,sys,urllib.request
from pathlib import Path
F=Path(__file__).resolve().parent; PY='/root/.car-studio-venv/bin/python'
SIGN='Fik Conciergerie. Tout Oran, sous une clé.'
TELE={'p:cars':(1000,1440),'p:dates':(300,300),'p:immo':(540,600),'p:vente':(330,420),'p:douane':(850,925),'p:prop':(540,760),'p:packs':(300,560),'p:ent':(120,420)}
CLES=[('douane|dedouan|import|europe|bateau',['bateau','p:douane','w_cargo','europe']),('appart|logement|villa|chez toi|bien a oran|visite',['terrasse','visite','villa','p:immo','porte']),('menage|voyageur|proprietaire|loue pas|ton bien',['menage','accueil','p:prop']),('entreprise|equipe|chauffeur|societe',['chauffeur','equipe','p:ent']),('occasion|acheter|vend|verifi',['inspect','capot','p:vente','photo_auto']),('pack|sejour',['coffre','jetski','p:packs']),('devis|contrat|dossier|nom',['cles2','dossier']),('aeroport|atterri|avion|vol',['air','valise','w_avion']),('prix|date|reserv|site',['p:dates','p:cars']),('.',['cle','w_corniche','oran','volant','poignee','dust'])]
sans=lambda s:__import__('unicodedata').normalize('NFD',s.lower()).encode('ascii','ignore').decode()
def cars_dispo(job): return [c for c in (job.get('cars') or {}) if (F.parent/'cars'/f'{c}.jpg').exists()]
def ok_src(s): return s=='cherche' or s in TELE or (s.startswith('v:') and re.fullmatch(r'v:[a-z0-9]+',s) and ((F/f'car/{s[2:]}.png').exists() or (F.parent/f'cars/{s[2:]}.jpg').exists())) or (F/'clip'/s).is_dir()
def titre(say):
    w=re.sub(r'[«»"]','',say).split();n=min(len(w),7);k=max(1,n//2);t=[x.rstrip('.,;:') for x in w[:n]];return t[:k]+['/']+['*'+x for x in t[k:]]
def plan_ia(says,cars,env):
    cat=json.loads((F/'catalogue.json').read_text());cat.update({'v:'+c:f'photo studio de la voiture {c}' for c in cars})
    p=f"""Tu es réalisateur de films publicitaires haut de gamme. Voix off, phrase par phrase : {json.dumps(says,ensure_ascii=False)}
Images disponibles : {json.dumps(cat,ensure_ascii=False)}
Pour CHAQUE phrase, dans l'ordre, donne {{"lab":"service en 1 à 3 mots MAJUSCULES (vide pour la 1re)","haut":"début du titre, 1 à 3 mots","bas":"fin du titre, 1 à 3 mots","sub":"précision de 2 à 5 mots ou vide","img":["1 ou 2 images de la liste, qui montrent ce que dit la phrase"]}}.
Images : si une phrase nomme un objet ou un lieu (valise, clé, mer, porte, lit…), son image le montre ; la 1re phrase passe en premier, c'est elle qui arrête le pouce.
Règles : le titre dit la même chose que la phrase, rien d'inventé (aucun chiffre ni promesse absents de la phrase), français parfait avec accents, chaque image utilisée une seule fois dans toute la pub. Titres en minuscules normales (majuscule au début et aux noms propres seulement), 2 à 5 mots en tout. Tutoiement (ton, ta, tes ; jamais vous, votre). Ne dis jamais qu'une voiture ou un logement est disponible. Réponds par le tableau JSON seul."""
    for m in ('gemini-3.8-flash','gemini-3.5-flash-lite','gemini-3.5-flash'):
        for k in [x for x in dict.fromkeys([env.get('GEMINI_API_KEY')]+(env.get('GEMINI_API_KEYS')or'').split(',')) if x]:
            try:
                r=json.load(urllib.request.urlopen(urllib.request.Request(f'https://generativelanguage.googleapis.com/v1beta/models/{m}:generateContent?key={k}',json.dumps({'contents':[{'parts':[{'text':p}]}],'generationConfig':{'responseMimeType':'application/json','temperature':.5}}).encode(),{'Content-Type':'application/json'}),timeout=45))
                x=json.loads(''.join(q.get('text','') for q in r['candidates'][0]['content']['parts']))
                if isinstance(x,list) and len(x)==len(says) and all(i.get('haut') and i.get('bas') for i in x): return x
            except Exception as e: print('plan',m,str(e)[:90],flush=True)
    return None
INTERDIT=re.compile(r'disponib|\b(vous|votre|vos|\w{3,}ez)\b|belgi|brux|\+32|garanti|meilleur prix|moins cher|n°',re.I)   # règles de Kouider : jamais « disponible », tutoiement, rien d'inventé
NOMS={'oran':'Oran','algerie':'Algérie','europe':'Europe','fik':'Fik','conciergerie':'Conciergerie','google':'Google','whatsapp':'WhatsApp','fiat':'Fiat','sandero':'Sandero','jogger':'Jogger','duster':'Duster','clio':'Clio','creta':'Creta','suv':'SUV'}
def casse(t):
    if sum(c.isupper() for c in t)>.5*max(1,sum(c.isalpha() for c in t)): t=' '.join(NOMS.get(sans(re.sub(r"\W",'',w)),w.lower()) if not re.search(r"['’]",w) else w.lower() for w in t.split())
    return t[:1].upper()+t[1:] if t else t
def pied(t):   # « SANS CAUTION · AÉROPORT D'ORAN » → « Sans caution · Aéroport d'Oran »
    return ' · '.join(re.sub(r"\b([dl]['’])(oran|alg[ée]rie|europe)\b",lambda m:m[1]+m[2].capitalize(),casse(p.strip())) for p in t.split('·') if p.strip())
def scenes(says,cars,env,ecrans=None):
    ia=plan_ia(says,cars,env) or [{} for _ in says];vus=set();out=[]
    for n,(say,x) in enumerate(zip(says,ia)):
        x={**x,**((ecrans or [])[n:n+1] or [None])[0]} if n<len(ecrans or []) and isinstance(ecrans[n],dict) else x   # 02/01 : titres écrits avec l'histoire (pub-film.ts)
        im=[i for i in (x.get('img') or []) if isinstance(i,str) and ok_src(i) and i not in vus][:2]
        # un chiffre absent de la voix n'a rien à faire à l'écran
        dit=re.findall(r'\d+',say);bon=lambda s:isinstance(s,str) and not INTERDIT.search(s) and all(c in dit for c in re.findall(r'\d+',s))
        x={**x,**{k:casse(x[k]) for k in('haut','bas','sub') if isinstance(x.get(k),str)}}
        if x.get('bas') and sans(x['bas'].split()[0]) not in NOMS: x['bas']=x['bas'][0].lower()+x['bas'][1:]
        if INTERDIT.search(str(x.get('lab') or '')): x['lab']=''
        if not im:
            c=next(v for r,v in CLES if re.search(r,sans(say)));im=[next((i for i in c+CLES[-1][1] if i not in vus),'oran')]
        vus.update(im);shots=[]
        for q,i in enumerate(im):
            if i in TELE: shots.append([i,*TELE[i],(n+q)%2])
            elif i=='air': shots.append([i,50,1.38,1.43])
            elif i in('trio','cherche') or i.startswith('v:'): shots.append([i])
            else: shots.append([i,16 if i in('berl','dust','fleet') else 4,1.01,1.07])
        w=[*x['haut'].split(),'/',*['*'+t for t in x['bas'].split()]] if x and bon(x.get('haut')) and bon(x.get('bas')) and len(x['haut'])<26 and len(x['bas'])<26 else titre(say)
        v=[]
        for t in w:   # « Oran ? » : le signe reste collé au mot
            if re.fullmatch(r'\*?[?!]',t):
                if v: v[-1]+='\u00a0'+t[-1]
            else: v.append(re.sub(r'(?<=\w)([?!])$','\u00a0\\1',t))
        w=v
        out.append(dict(lab=(x.get('lab') or '')[:22].upper() if n else '',w=w,sub=(x.get('sub') or '')[:38] if bon(x.get('sub') or '') else '',shots=shots))
    return out
def fabrique(job,d,env,remy):
    os.chdir(F);sys.path.insert(0,str(F));import tts,decoupe
    i='auto_'+re.sub(r'\W','',str(job['id']))[:20];S=job['cfg']['scenes'];says=[re.sub(r'\s+',' ',s['say']).strip() for s in S if s.get('say')];ecrans=[s.get('ecran') for s in S if s.get('say')]
    fin=says.pop() if S[-1].get('type')=='cta' and len(says)>2 else None
    url=fin if fin and re.search('conciergerie',sans(fin)) and len(fin)<90 else 'Réserve sur fik conciergerie point com.'
    lit=lambda t:re.sub(r'fik ?conciergerie\.com','Fik Conciergerie point com',t,flags=re.I)
    T={i:[*map(lit,says),SIGN,lit(url)]};Path('voix').mkdir(exist_ok=True);wav=f'voix/{i}.wav'
    txt='\n'.join(T[i]);memo=Path(wav+'.txt')   # même texte déjà enregistré : on ne regaspille pas le petit quota gratuit
    r=('OK','déjà enregistré') if memo.exists() and memo.read_text()==txt and Path(wav).exists() else tts.say(txt,wav);voix='algieba'
    if r[0]!='KO': memo.write_text(txt)
    if r[0]=='KO':
        print('voix Algieba indisponible → Rémy',r[1][-200:],flush=True);voix='remy';remy(T[i],F/'vo'/i)   # même personne partout dans la pub
    else:
        decoupe.cut(wav,[i],T);ds=[decoupe.dur(f'vo/{i}/{n}.wav') for n in range(len(T[i]))];deb=[len(t)/x for t,x in zip(T[i],ds)]
        if max(deb)>34 or min(deb)<6: raise RuntimeError(f'découpe de la voix douteuse {[round(x,1) for x in ds]}')
    for c in cars_dispo(job):
        if not (F/f'car/{c}.png').exists() or (F/f'car/{c}.png').stat().st_mtime<(F.parent/f'cars/{c}.jpg').stat().st_mtime: subprocess.run([PY,'detoure.py',f'../cars/{c}.jpg'],timeout=90)
    sc=scenes(says,cars_dispo(job),env,ecrans);foot=pied(re.sub('<[^>]+>','',str(S[-1].get('foot') or '')).strip())[:52] or 'Location · Immobilier · Import · Packs'
    J=dict(foot=foot,scenes=sc,sign=len(says),url_v=len(says)+1)
    m=job['cfg'].get('music')
    if m and (F.parent/m).exists(): J['musique']=str(F.parent/m)
    Path(f'films/{i}.json').write_text(json.dumps(J,ensure_ascii=False,indent=1));subprocess.run(['rm','-rf',f'job/{i}'])
    subprocess.run(['nice','-n','15','bash','rendu.sh',i],check=True,timeout=3*3600)
    if not Path(f'job/{i}/pub_sans_musique.mp4').exists(): subprocess.run(['nice','-n','15','bash','rendu.sh',i],check=True,timeout=3*3600)   # mémoire basse : on reprend
    nm,mu=Path(f'job/{i}/pub_sans_musique.mp4'),Path(f'job/{i}/pub_musique.mp4')
    if not nm.exists(): raise RuntimeError('film incomplet')
    a,b=d/'pub.mp4',d/'pub_sans_musique.mp4';__import__('shutil').copy(mu if mu.exists() else nm,a);__import__('shutil').copy(nm,b);subprocess.run(['rm','-rf',f'job/{i}/out',f'job/{i}/v.mp4']);return a,b,voix
