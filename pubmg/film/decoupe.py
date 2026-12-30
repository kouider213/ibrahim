# Un enregistrement (plusieurs pubs) -> vo/<pub>/<n>.wav. Repère les phrases avec Whisper, coupe dans les vrais silences.
import json,sys,re,subprocess,unicodedata,difflib,os
E={l.split('=',1)[0]:l.split('=',1)[1].strip().strip('"') for l in open('/root/dzaryx/.env') if '=' in l}
nz=lambda s:re.sub(r'[^a-z0-9]','',unicodedata.normalize('NFD',s.lower()).encode('ascii','ignore').decode())
def ff(*a): return subprocess.run(['ffmpeg','-hide_banner','-y',*a],capture_output=True,text=True,check=True).stderr
dur=lambda f:float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',f]))
def whisper(f,words=True):
    ff('-i',f,'-ac','1','-ar','16000','-b:a','64k',f+'.t.mp3')
    c=['curl','-s','--max-time','60','https://api.groq.com/openai/v1/audio/transcriptions','-H','Authorization: Bearer '+E['GROQ_API_KEY'],'-F','file=@'+f+'.t.mp3','-F','model=whisper-large-v3','-F','language=fr','-F','response_format=verbose_json']+(['-F','timestamp_granularities[]=word'] if words else [])
    import time
    for m in ('whisper-large-v3','whisper-large-v3-turbo','whisper-large-v3-turbo'):   # quota du jour atteint sur l'un → l'autre
        c2=[x.replace('model=whisper-large-v3','model='+m) if x.startswith('model=') else x for x in c]
        try: r=json.loads(subprocess.run(c2,capture_output=True,text=True).stdout or '{}')
        except ValueError: r={}
        if 'text' in r: break
        if m.endswith('turbo'): time.sleep(12)
    os.remove(f+'.t.mp3')
    if words and not r.get('words'): raise RuntimeError('Whisper indisponible : découpe impossible')
    return r
def cut(wav,ids,S):
    L=[(p,i,t) for p in ids for i,t in enumerate(S[p])];D=dur(wav)
    W=[(nz(w['word']),w['start'],w['end']) for w in whisper(wav).get('words',[])];W=[w for w in W if w[0]]
    X=[(nz(w),k) for k,(_,_,t) in enumerate(L) for w in t.split() if nz(w)]
    st={};en={}
    for a,b,n in difflib.SequenceMatcher(None,[x[0] for x in X],[w[0] for w in W],autojunk=False).get_matching_blocks():
        for j in range(n):
            k=X[a+j][1];st[k]=min(st.get(k,9e9),W[b+j][1]);en[k]=max(en.get(k,0),W[b+j][2])
    e=ff('-i',wav,'-af','silencedetect=n=-38dB:d=0.14','-f','null','-')
    G=list(zip([float(x) for x in re.findall(r'silence_start: ([\d.-]+)',e)],[float(x) for x in re.findall(r'silence_end: ([\d.]+)',e)]))
    n=len(L);c=[len(t)+9 for *_,t in L];tot=sum(c)
    # programmation dynamique : n-1 silences dans l'ordre, longs, près de l'endroit attendu, durées proportionnées au texte
    G=[g for g in G if g[0]>.4 and g[1]<D-.4];rate=D/tot
    INF=1e9;best=[[INF]*len(G) for _ in range(n-1)];prev=[[-1]*len(G) for _ in range(n-1)]
    def cost(k,g):
        m=(g[0]+g[1])/2;r=-2.2*min(g[1]-g[0],1.1)
        if k in en and k+1 in st:
            a,b=sorted((en[k],st[k+1]));r+=1.6*max(0,a-.35-m,m-b-.35)
        return r
    def seg(k,a,b): x=c[k]*rate;return .9*abs((b-a)-x)/x
    for k in range(n-1):
        for j,g in enumerate(G):
            if k==0: best[0][j]=cost(0,g)+seg(0,0,g[0]);continue
            for i in range(j):
                v=best[k-1][i]+seg(k,G[i][1],g[0])
                if v<best[k][j]: best[k][j]=v;prev[k][j]=i
            best[k][j]+=cost(k,g)
    j=min(range(len(G)),key=lambda q:best[n-2][q]+seg(n-1,G[q][1],D));B=[j]
    for k in range(n-2,0,-1): j=prev[k][j];B.append(j)
    B=[G[q] for q in B[::-1]];s=[0]+[b[1] for b in B];f=[b[0] for b in B]+[D]
    for (p,i,t),a,b in zip(L,s,f):
        os.makedirs(f'vo/{p}',exist_ok=True);a=max(0,a-.05);b=min(D,b+.1);d=b-a;o=f'vo/{p}/{i}.wav'
        ff('-ss',str(a),'-t',str(d),'-i',wav,'-af',f"afade=t=in:d=0.02,afade=t=out:st={d-.06}:d=0.06,highpass=f=70,equalizer=f=180:t=q:w=1:g=1.5,equalizer=f=4200:t=q:w=1:g=1.5,acompressor=threshold=-20dB:ratio=2.5:attack=8:release=120,loudnorm=I=-17:TP=-2,silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.06,areverse,aresample=48000",'-ac','1',o)
    return L
if __name__=='__main__':
    from concurrent.futures import ThreadPoolExecutor as TP
    S=json.load(open('scripts.json'));w=sys.argv[1];ids=os.path.basename(w)[:-4].split('_');L=cut(w,ids,S)
    # une seule écoute par pub (limite Groq : 20 appels par minute) : les morceaux recollés avec un blanc doivent redonner le texte
    for p in ids:
        n=len(S[p]);f=f'vo/{p}/_.wav';ff(*sum([['-i',f'vo/{p}/{i}.wav'] for i in range(n)],[]),'-filter_complex',''.join(f'[{i}]apad=pad_dur=0.7[a{i}];' for i in range(n))+''.join(f'[a{i}]' for i in range(n))+f'concat=n={n}:v=0:a=1',f)
        h=whisper(f,False).get('text','(rien)').replace('au rang','Oran').replace('FIC','Fik').replace('fic','fik');os.remove(f);a=nz(' '.join(S[p]));b=nz(h)
        print('ok' if difflib.SequenceMatcher(None,a,b).ratio()>.9 else '??',p,[round(dur(f'vo/{p}/{i}.wav'),2) for i in range(n)],h)
