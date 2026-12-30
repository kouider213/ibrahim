# monte.py prep <id> | son <id> | final <id>   (films/<id>.json -> job/<id>/…)
import json,sys,subprocess,wave,os,numpy as np
from pathlib import Path
SR=48000;dur=lambda f:float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',str(f)]))
def ff(*a): subprocess.run(['ffmpeg','-v','error','-y',*map(str,a)],check=True)
def tailles():
    import glob,struct   # hauteur de chaque voiture détourée (largeur 1040) lue dans l'en-tête PNG
    T={}
    for f in glob.glob('car/*.png'):
        w,h=struct.unpack('>II',open(f,'rb').read(24)[16:24]);T[os.path.basename(f)[:-4]]=round(h*1040/w)
    open('car/tailles.js','w').write('window.TAILLE='+json.dumps(T))
def prep(i):
    tailles()
    J=json.load(open(f'films/{i}.json'));V=J.get('voix',i);t=0;P=[]
    for n,s in enumerate(J['scenes']):
        vs=s.get('v',[n]);t0=t;t+=.1
        for k in vs: P.append((k,round(t,3)));t+=dur(f'vo/{V}/{k}.wav')+(.1 if k!=vs[-1] else 0)
        t+=.08+s.get('hold',0);t=round(t*30)/30;s.update(s=t0,e=t,i=n);[J.setdefault('bruits',[]).append([p['bruit'],round(t0+p['t'],3),.6]) for p in s.get('parts',[]) if p.get('bruit')]
    e=J.get('sign',len(J['scenes']));u=J.get('url_v');Z=dict(s=t);t+=.35;P.append((e,round(t,3)));d=dur(f'vo/{V}/{e}.wav');Z['tout']=round(.35+d*.5,3);t+=d
    if u is not None: t+=.15;P.append((u,round(t,3)));Z['url']=round(t-.05,3);t+=dur(f'vo/{V}/{u}.wav')+1.2
    else: Z['url']=round(t-.35,3);t+=1.9
    t=round(t*30)/30;J.update(fin=Z,end=t,vo=P,voix=V);os.makedirs(f'job/{i}',exist_ok=True);json.dump(J,open(f'job/{i}/film.json','w'),ensure_ascii=False);print(i,round(t,2),round(t*30));return J
def L(f,af='anull'): return np.frombuffer(subprocess.run(['ffmpeg','-v','error','-i',str(f),'-af',af,'-f','f32le','-ac','1','-ar',str(SR),'-'],capture_output=True,check=True).stdout,'f4').copy()
def son(i):
    J=json.load(open(f'job/{i}/film.json'));N=int(J['end']*SR)+1;rng=np.random.default_rng(1);v=np.zeros((N,2));o=np.zeros((N,2))
    def put(b,x,t,g,pan=0.):
        k=int(max(0,t)*SR);x=x[:N-k];b[k:k+len(x),0]+=x*g*(1-max(0,pan));b[k:k+len(x),1]+=x*g*(1+min(0,pan))
    tt=lambda d:np.arange(int(d*SR))/SR
    def boom(d=1.3): t=tt(d);return np.sin(2*np.pi*(38*t+34*(1-np.exp(-t*9))/9))*np.exp(-t*3.6)*np.minimum(1,t*200)
    def lp(x,fc): F=np.fft.rfft(x);f=np.fft.rfftfreq(len(x),1/SR);return np.fft.irfft(F/(1+(f/fc)**4),len(x))
    bp=lambda x,a,b:lp(x,b)-lp(x,a);nm=lambda y:y/abs(y).max()
    def air(d=.55): t=tt(d);return nm(bp(rng.normal(size=len(t)),300,2600)*np.sin(np.pi*(t/d)**.7)**2)
    def shim(d=2.6): t=tt(d);return nm(sum(np.sin(2*np.pi*f*t+p)*np.exp(-t*(1.1+f/2500))*a for f,a,p in((523.25,.5,0),(783.99,.5,1),(1046.5,.45,2),(1567.98,.3,.5),(2093,.2,1.4))))*np.minimum(1,t*60)
    # 30/12 Kouider : « à la fin il y a un grésillement comme un micro » = tintement de clé (3-7 kHz) + souffle montant. Plus de bruit aigu : montée grave et douce.
    def swell(d=1.1): t=tt(d);return nm(sum(np.sin(2*np.pi*f*t)*a for f,a in((65.4,1),(98,.7),(130.8,.5),(196,.25))))*(t/d)**2.2*np.clip((d-t)/.05,0,1)
    put(o,boom(),0,.55)
    for n,s in enumerate(J['scenes']):
        if n: put(o,air(),s['s']-.24,.3,(-1)**n*.5);put(o,boom(.7),s['s'],.26)
        q=(s['e']-s['s'])/len(s['shots'])
        for k in range(1,len(s['shots'])): put(o,boom(.4),s['s']+(s['shots'][k][5] if len(s['shots'][k])>5 else k*q),.15)
    for f,t,g in J.get('bruits',[]): put(o,L(f'../sfx/{f}.wav'),t,g)
    Z=J['fin'];put(o,swell(),Z['s']-1.1,.2);put(o,boom(1.2),Z['s']+.02,.4)
    for k,t in J['vo']: put(v,L(f"vo/{J['voix']}/{k}.wav",'deesser=i=0.45:m=0.6:f=0.5,equalizer=f=7500:t=q:w=0.8:g=-3,lowpass=f=11000'),t,1)
    def out(m,f):
        m=m/max(1,abs(m).max()/.95);w=wave.open(f,'wb');w.setnchannels(2);w.setsampwidth(2);w.setframerate(SR);w.writeframes((m*32767).astype('<i2').tobytes());w.close()
    out(v+o*.55,f'job/{i}/nm.wav')
    m=J.get('musique')
    if m:   # musique douce, baissée sous la voix
        x=L(m)[int(J.get('mus_debut',0)*SR):][:N];
        while len(x)<N:   # musique plus courte que le film : boucle avec fondu
            c=min(int(.8*SR),len(x)//3);r=np.linspace(0,1,c);y=L(m)[:N];x=np.r_[x[:-c],x[-c:]*(1-r)+y[:c]*r,y[c:]]
        x=x[:N];x=x/np.sqrt((x**2).mean())*.075
        e=np.sqrt(np.convolve(v[:,0]**2,np.ones(9600)/9600,'same'));g=1-.55*np.clip(e/.05,0,1);g=np.convolve(g,np.ones(9600)/9600,'same');fo=np.clip((N-np.arange(N))/(1.3*SR),0,1)*np.clip(np.arange(N)/(.15*SR),0,1)
        out(v+o*.5+(x*g*fo)[:,None],f'job/{i}/m.wav')
def final(i):
    J=json.load(open(f'job/{i}/film.json'));n=round(J['end']*30);h=len(list(Path(f'job/{i}/out').glob('*.jpg')))
    if h!=n: print('MANQUE',i,h,n);return
    ff('-framerate',30,'-i',f'job/{i}/out/%05d.jpg','-c:v','libx264','-preset','veryfast','-crf',18,'-maxrate','13M','-bufsize','26M','-pix_fmt','yuv420p',f'job/{i}/v.mp4')
    for w,o in(('nm','pub_sans_musique'),('m','pub_musique')):
        if os.path.exists(f'job/{i}/{w}.wav'): subprocess.run([sys.executable,'niveau.py',f'job/{i}/v.mp4',f'job/{i}/{w}.wav',f'job/{i}/{o}.mp4'],check=True)
    print('fini',i,n)
if __name__=='__main__':
    for i in sys.argv[2:]: globals()[sys.argv[1]](i)
