"""Anime les images d'un épisode ICI, sans Kaggle : relief (profondeur), Zitoun qui parle et cligne, bras, pluie, fumée, confettis.
/root/.car-studio-venv/bin/python zitoun/animer.py ep1 [k] [t1,t2 = images test]   → clips/p<k>.mp4, à la durée exacte de la voix"""
import sys,json,subprocess,os
from pathlib import Path
import numpy as np, cv2
cv2.setNumThreads(1)
H=Path(__file__).resolve().parent; d=H/sys.argv[1]; only=sys.argv[2] if len(sys.argv)>2 else None; test=[float(x) for x in sys.argv[3].split(',')] if len(sys.argv)>3 else None
W0,H0=1080,1920; FPS=30; GAP=.16
sc=json.loads((d/'scenes.json').read_text()); VW=json.loads((d/'vo/vo_words.json').read_text()); A=json.loads((d/'anim.json').read_text())
DEPTH=os.environ.get('DEPTH','/root/dzaryx/pubmg/zitoun/depth.onnx')
def times():
    t=0;o={}
    for i,s in enumerate(sc):
        lead=.05 if i==0 else .1; v=VW[s['k']]['words'][-1]; L=lead+v['t']+v['d']+GAP+s.get('tenir',0)+(.75 if i==len(sc)-1 else 0); o[s['k']]=(t,lead,L); t+=L
    return o
def envelope(k,lead,n):
    pcm=np.frombuffer(subprocess.run(['ffmpeg','-v','error','-i',str(d/f'vo/vo_{k}.mp3'),'-ac','1','-ar','16000','-f','s16le','-'],capture_output=True).stdout,np.int16)/32768
    e=np.array([np.sqrt(np.mean(pcm[max(0,int((f/FPS-lead)*16000)-300):max(1,int((f/FPS-lead)*16000)+500)]**2)+1e-9) if f/FPS>=lead and int((f/FPS-lead)*16000)<len(pcm) else 0 for f in range(n)])
    e=np.clip(e/(np.percentile(e[e>0],88)+1e-6),0,1.1); e[e<.12]=0; return np.convolve(np.pad(e,1,'edge'),[.22,.56,.22],'valid')
def depth(im):
    import onnxruntime as o
    p=o.SessionOptions(); p.intra_op_num_threads=2; s=o.InferenceSession(DEPTH,p); a=cv2.resize(im,(714,714),interpolation=cv2.INTER_AREA).astype(np.float32)/255
    a=((a-[.485,.456,.406])/[.229,.224,.225]).astype(np.float32); q=s.run(None,{s.get_inputs()[0].name:a.transpose(2,0,1)[None]})[0].squeeze(); q=(q-q.min())/(q.max()-q.min())
    return cv2.GaussianBlur(cv2.resize(q,(W0,H0)),(0,0),9)
RM=lambda a,x,y,i,**k:cv2.remap(a,x.astype(np.float32),y.astype(np.float32),i,**k)
ss=lambda x:(lambda u:u*u*(3-2*u))(np.clip(x,0,1))
Y,X=np.mgrid[0:H0,0:W0].astype(np.float32)
def light(im,x,y,r):
    """Phare exact : le blob clair le plus proche du point donné."""
    g=im.max(2)[int(y-r*1.6):int(y+r*1.6),int(x-r*1.6):int(x+r*1.6)]; g=(im.min(2)[int(y-r*1.6):int(y+r*1.6),int(x-r*1.6):int(x+r*1.6)]>95).astype(np.uint8)&(g>225)
    n,l,s,c=cv2.connectedComponentsWithStats(g.astype(np.uint8)); i=1+int(np.argmax(s[1:,4])); return x-r*1.6+c[i][0],y-r*1.6+c[i][1],s[i][2]/2,s[i][3]/2
def blend(im,col,m): m=m[...,None]; return im*(1-m)+np.array(col,np.float32)*m
def ell(cx,cy,rx,ry,soft=1.4,y0=0,x0=0,h=0,w=0,rot=0):
    yy,xx=np.mgrid[y0:y0+h,x0:x0+w].astype(np.float32); u,v=xx-cx,yy-cy; c,s=np.cos(rot),np.sin(rot); u,v=u*c+v*s,-u*s+v*c
    return np.clip((1-np.sqrt((u/max(rx,.5))**2+(v/max(ry,.5))**2))*min(rx,ry)/soft+.5,0,1)
def eye(im,L,look,blink,lid,wide=1):
    x,y,rx,ry=L; r=int(max(rx,ry)*1.7); x0,y0=int(x)-r,int(y)-r; p=im[y0:y0+2*r,x0:x0+2*r]; a=dict(y0=y0,x0=x0,h=2*r,w=2*r)
    p=blend(p,(255,246,222),ell(x,y,rx*.98,ry*.98,2.5,**a)*.55)
    px,py=x+look[0]*rx*.26,y+look[1]*ry*.24; q=.6*wide
    p=blend(p,(74,38,18),ell(px,py,rx*q,ry*q,2.2,**a)); p=blend(p,(150,84,38),ell(px,py+ry*.1,rx*q*.78,ry*q*.76,5,**a)*.75); p=blend(p,(18,9,6),ell(px,py,rx*q*.55,ry*q*.55,2,**a))
    p=blend(p,(255,255,255),ell(px-rx*.2,py-ry*.22,rx*.17,ry*.17,1.6,**a)); p=blend(p,(255,240,210),ell(px+rx*.2,py+ry*.2,rx*.08,ry*.08,1.5,**a)*.8)
    if blink>.02:   # paupière de métal qui descend, avec son arête claire
        disk=ell(x,y,rx*1.08,ry*1.08,1.6,**a); yy=np.mgrid[y0:y0+2*r,x0:x0+2*r][0].astype(np.float32); xx=np.mgrid[y0:y0+2*r,x0:x0+2*r][1]
        edge=y-ry*1.08+2.16*ry*blink+(1-((xx-x)/rx)**2).clip(0)*ry*.22*(1 if blink<.98 else .4)*np.sin(np.pi*min(blink,1)*.5); m=disk*np.clip((edge-yy)/1.6+.5,0,1)
        sh=np.clip(1.18-.5*(yy-(y-ry))/(2*ry),.6,1.25)[...,None]; p=p*(1-m[...,None])+np.array(lid,np.float32)*sh*m[...,None]
        ln=disk*np.exp(-((yy-edge)/2.3)**2); p=blend(p,(28,36,18),ln*.75)
        if blink>.85: q2=y+ry*.18+(1-((xx-x)/rx)**2).clip(0)*ry*.38; p=blend(p,(24,32,16),np.exp(-((yy-q2)/2.6)**2)*(np.abs(xx-x)<rx*.86)*.85)   # œil fermé : trait souriant
    im[y0:y0+2*r,x0:x0+2*r]=p
def mouth(im,M,o,body):
    x,y,w,rot=M; w=w*(1-.13*o); h=w*(.05+.5*o); r=int(w*.95); x0,y0=int(x)-r,int(y)-r; yy,xx=np.mgrid[y0:y0+2*r,x0:x0+2*r].astype(np.float32); c,s=np.cos(rot),np.sin(rot); u=((xx-x)*c+(yy-y)*s)/(w/2); v=-(xx-x)*s+(yy-y)*c
    curve=lambda k:k*(1-u*u); top=curve(w*.13)-w*.07; bot=top+np.sqrt(np.clip(1-u*u,0,1))*h; ins=(np.abs(u)<1)
    m=np.clip((v-top)/1.5+.5,0,1)*np.clip((bot-v)/1.5+.5,0,1)*ins; p=im[y0:y0+2*r,x0:x0+2*r]
    rim=np.clip((v-top+w*.045)/2+.5,0,1)*np.clip((bot+w*.045-v)/2+.5,0,1)*(np.abs(u)<1.05); p=blend(p,np.array(body)*.45,rim*.85); p=blend(p,(48,14,16),m)
    if o>.12:
        t=np.clip(1-np.sqrt((u/.55)**2+((v-bot)/(h*.62+1))**2),0,1)*4; p=blend(p,(206,84,78),np.clip(t,0,1)*m*.95)
        p=blend(p,(250,244,230),np.clip((top+h*.2-v)/1.5+.5,0,1)*m*(np.abs(u)<.74)*.95)
    im[y0:y0+2*r,x0:x0+2*r]=p
def win(x0,y0,x1,y1,f):
    return ss((X-x0)/f+.5)*ss((x1-X)/f+.5)*ss((Y-y0)/f+.5)*ss((y1-Y)/f+.5)
def scene(k,job=None):
    c=A[k]; T=times(); t0,lead,L=T[k]; tot=sum(1 for _ in range(round(t0*FPS),round((t0+L)*FPS)))+2
    src=cv2.cvtColor(cv2.imread(str(d/f'img/{k}.png')),cv2.COLOR_BGR2RGB)
    for x,y,r in c.get('efface',[]): m=np.zeros(src.shape[:2],np.uint8); cv2.circle(m,(x,y),r,255,-1); src=cv2.inpaint(src,m,7,cv2.INPAINT_TELEA)
    for q in c.get('lisse',[]): m=np.zeros(src.shape[:2],np.uint8); cv2.polylines(m,[np.array(q,np.int32)],False,255,9); src=cv2.inpaint(src,m,5,cv2.INPAINT_TELEA)
    S=W0/src.shape[1]; big=cv2.resize(src,(W0,H0),interpolation=cv2.INTER_LANCZOS4).astype(np.float32); bl=cv2.GaussianBlur(big,(0,0),1.6); base=np.clip(big+.55*(big-bl),0,255)
    dp=depth(src); eyes=[light(base,x*S,y*S,r*S) for x,y,r in c['yeux']]; M=[c['bouche'][0]*S,c['bouche'][1]*S,c['bouche'][2]*S,c['bouche'][3]]
    if test: print(k,[tuple(round(v) for v in e) for e in eyes],tot)
    lids=[np.median(base[int(y-ry*2.0):int(y-ry*1.45),int(x-rx*.5):int(x+rx*.5)].reshape(-1,3),0)*.93 for x,y,rx,ry in eyes]   # paupière = couleur de la carrosserie juste au-dessus
    g=max(lids,key=lambda c:c[1]-(c[0]+c[2])/2); lids=[g,g]   # le plus vert des deux (l'autre peut tomber sur du chrome)
    env=envelope(k,lead,tot); rng=np.random.default_rng(int(k)); bl_t=c.get('cligne',[.9,2.6,4.4]); body=c.get('peau',[92,122,58])
    b=[v*S for v in c['auto']]; Wc=win(b[0],b[1],b[2],b[3]+30,90); loc=[]
    for q in c.get('bouge',[]): x0,y0,x1,y1=[v*S for v in q['zone']]; loc.append((q,win(x0,y0,x1,y1,q.get('flou',70)),q['pivot'][0]*S,q['pivot'][1]*S))
    fx=FX(c.get('effet'),c,S,rng)
    out=None
    if not test: out=subprocess.Popen(['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s',f'{W0}x{H0}','-r','30','-i','-','-c:v','libx264','-preset','veryfast','-crf','14','-pix_fmt','yuv420p',str(d/f'clips/p{k}.mp4')],stdin=subprocess.PIPE)
    fr=[int(round(t*FPS)) for t in test] if test else range(tot); lk=np.zeros(2)
    for f in fr:
        t=f/FPS; u=f/tot; e=float(env[min(f,tot-1)]); im=base.copy()
        look=np.array(next((v[1:3] for v in reversed(c['regard']) if t>=v[0]),[0,0]),float); lk=look if test else lk+(look-lk)*.28
        bk=max([1-abs((t-q-.09)/.09) if abs(t-q-.09)<.09 else 0 for q in bl_t]+[0]); bk=min(1,bk*1.35)
        fx.behind(im,t)
        for E,lid in zip(eyes,lids): eye(im,E,lk,max(bk,c.get('mi',0)),lid,1.08 if t<.4 else 1)
        mouth(im,M,e,body)
        # caméra : relief + avancée, et un vrai changement de cadre au milieu si demandé
        z,cx,cy=c['cam'][0],c['cam'][1]*W0,c['cam'][2]*H0; zz=z+(c['cam'][3]-z)*ss(u) if len(c['cam'])>3 else z
        for q in c.get('coupe',[]):
            if t>=q[0]: zz=q[1]+.05*ss((t-q[0])/2.5); cx,cy=q[2]*W0,q[3]*H0
        sx=cx+(X-cx)/zz; sy=cy+(Y-cy)/zz; sx=np.clip(sx,0,W0-1); sy=np.clip(sy,0,H0-1)
        D=RM(dp,sx,sy,cv2.INTER_LINEAR); a=c.get('relief',[26,8]); ph=np.sin(np.pi*(u-.5)); sx=sx+(D-.45)*a[0]*ph; sy=sy+(D-.45)*a[1]*np.cos(t*.9)
        # Zitoun rebondit sur ses roues quand il parle
        wy=RM(Wc,sx,sy,cv2.INTER_LINEAR); hop=.016*e+.0045*np.sin(t*6.3); tilt=.007*np.sin(t*4.1)*(.4+e); by=b[3]; bx=(b[0]+b[2])/2
        dy=(sy-by)*hop/(1+hop)+(sx-bx)*tilt; dx=-(sx-bx)*hop*.35+(sy-by)*tilt*.9; sy2=sy-wy*dy; sx2=sx-wy*dx
        for q,w,px,py in loc:
            ww=RM(w,sx,sy,cv2.INTER_LINEAR); s=np.sin(t*q['v']+q.get('p',0)); g=q.get('parle',0)*e; an=np.deg2rad(q.get('rot',0))*s; ox=q.get('dx',0)*S*s; oy=q.get('dy',0)*S*(abs(s) if q.get('saut') else s)+q.get('dy',0)*S*g
            rx,ry=sx-px-ox,sy-py-oy; sx2=sx2+ww*((rx*np.cos(an)+ry*np.sin(an)+px)-sx); sy2=sy2+ww*((-rx*np.sin(an)+ry*np.cos(an)+py)-sy)
        r=RM(im,sx2,sy2,cv2.INTER_CUBIC,borderMode=cv2.BORDER_REFLECT)
        r=fx.front(r,t); r=np.clip(r,0,255).astype(np.uint8)
        if test: cv2.imwrite(str(d/f'test/{k}_{t:.2f}.jpg'),cv2.cvtColor(r,cv2.COLOR_RGB2BGR))
        else: out.stdin.write(r.tobytes())
    if out: out.stdin.close(); out.wait(); print('clip',k,tot)
class FX:
    def __init__(s,kind,c,S,rng):
        s.k=kind or []; s.c=c; s.S=S; s.r=rng; n=170
        s.p=rng.random((n,6)).astype(np.float32)
        yy,xx=np.mgrid[-1:1:96j,-1:1:96j]; q=np.clip(1-np.sqrt(xx**2+yy**2),0,1); s.puff=(q**1.3).astype(np.float32)
        s.vig=(1-.2*np.clip(((X/W0-.5)**2*2.2+(Y/H0-.52)**2*1.5),0,1))[...,None]
    def sprite(s,im,x,y,r,col,a):
        r=int(max(r,2)); x0,y0=int(x)-r,int(y)-r; X0,Y0,X1,Y1=max(x0,0),max(y0,0),min(x0+2*r,W0),min(y0+2*r,H0)
        if X1<=X0 or Y1<=Y0: return
        m=cv2.resize(s.puff,(2*r,2*r))[Y0-y0:Y1-y0,X0-x0:X1-x0]*a; im[Y0:Y1,X0:X1]=im[Y0:Y1,X0:X1]*(1-m[...,None])+np.array(col,np.float32)*m[...,None]
    def behind(s,im,t):
        if 'fumee' in s.k:
            x,y=s.c['tuyau'][0]*s.S,s.c['tuyau'][1]*s.S
            for i in range(26):
                a=(t*.42+i/26)%1; w=s.p[i]; s.sprite(im,x-a*330*(.7+.6*w[0])+np.sin(a*7+w[1]*6)*20,y-a*330*(.7+.5*w[2]),22+a*92,(62+30*w[3],)*3,.62*(1-a)*min(1,a*9))
        if 'mer' in s.k:
            x0,y0,x1,y1=[int(v*s.S) for v in s.c['eau']]
            for i in range(70):
                w=s.p[i]; b=max(0,np.sin(t*(2+3*w[2])+w[3]*20)); s.sprite(im,x0+w[0]*(x1-x0),y0+w[1]*(y1-y0),4+6*w[4],(235,226,190),.6*b)
        if 'lampe' in s.k:
            x,y=[v*s.S for v in s.c['lampe']]; s.sprite(im,x,y,330,(255,196,110),.13+.04*np.sin(t*9)*np.sin(t*23))
    def front(s,im,t):
        if 'pluie' in s.k:
            lay=np.zeros((H0//2,W0//2),np.float32)
            for w in s.p:
                v=1.5+w[2]*1.3; y=((w[1]+t*v)%1.15-.1)*H0/2; x=w[0]*W0/2-(y*.05); l=22+30*w[3]; cv2.line(lay,(int(x),int(y)),(int(x-l*.05),int(y+l)),float(.12+.24*w[4]),1,cv2.LINE_AA)
            m=cv2.resize(lay,(W0,H0))[...,None]; im=im*(1-m)+np.array((205,220,245),np.float32)*m
        if 'poussiere' in s.k:
            for w in s.p[:60]: s.sprite(im,(w[0]+.03*np.sin(t*.7+w[3]*9))*W0,((w[1]-t*.025*(1+w[2]))%1)*H0,4+7*w[4],(255,214,130),.5*(.5+.5*np.sin(t*1.7+w[5]*9)))
        if 'confettis' in s.k:
            for i,w in enumerate(s.p[:s.c.get('nb',46)]):
                y=((w[1]+t*(.2+.18*w[2]))%1.1-.05)*H0; x=(w[0]+.03*np.sin(t*2+w[3]*8))*W0; an=t*(3+5*w[4])+w[5]*6; a,bb=9+13*w[2],abs(np.cos(an))*9+1.5
                col=[(255,205,84),(255,235,170),(214,150,40),(150,180,80)][i%4]; q=cv2.boxPoints(((float(x),float(y)),(a*2,bb*2),float(np.rad2deg(an*.6)))); cv2.fillPoly(im,[q.astype(np.int32)],tuple(float(v*(.65+.35*abs(np.cos(an)))) for v in col),cv2.LINE_AA)
        return im*s.vig
if __name__=='__main__':
    (d/'test').mkdir(exist_ok=True); (d/'clips').mkdir(exist_ok=True)
    for s in sc:
        if only in (None,'tout') or s['k'] in only.split('+'): scene(s['k'])
