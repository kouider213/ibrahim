import cv2,numpy as np,sys,subprocess,os
cv2.setNumThreads(1);W,H=1080,1920
def depth(im):
    import onnxruntime as o
    p=o.SessionOptions();p.intra_op_num_threads=2;s=o.InferenceSession('/root/dzaryx/pubmg/zitoun/depth.onnx',p);a=cv2.resize(im,(714,714),interpolation=cv2.INTER_AREA).astype('f4')/255
    a=((a-[.485,.456,.406])/[.229,.224,.225]).astype('f4');q=s.run(None,{s.get_inputs()[0].name:a.transpose(2,0,1)[None]})[0].squeeze();q=(q-q.min())/(np.ptp(q)+1e-6)
    return cv2.GaussianBlur(cv2.dilate(cv2.resize(q,(W,H)).astype('f4'),np.ones((9,9))),(0,0),8)
Y,X=np.mgrid[0:H,0:W].astype('f4')
# nom: zoom, pan x, pan y (px), foyer, soleil(x,y) , effet
C={'oran':(.1,30,-8,(400,900),None,''),'portoran':(.1,40,-8,(540,900),None,''),'cle':(.13,34,-10,(540,900),(790,790),''),'porte':(.17,-46,0,(620,900),(720,760),''),'balcon':(.15,40,-8,(640,760),(740,780),'rideau'),'coffre':(.13,-26,-14,(640,820),(765,815),''),'occasion':(.09,64,0,(560,1000),None,'balayage'),'lit':(.12,-54,-16,(560,1150),None,'rideau2'),'affaires':(.15,30,-6,(620,950),None,'')}
NEW={'bateau': (0.12, 0, -10), 'europe': (0.13, 60, 0), 'capot': (0.1, -50, 0), 'inspect': (0.11, 40, -6), 'cles2': (0.12, -40, -8), 'dossier': (0.11, 30, -8), 'tel_nuit': (0.11, -36, -6), 'accueil': (0.13, 36, -8), 'menage': (0.12, -44, -6), 'valise': (0.13, -34, -8), 'photo_auto': (0.11, 44, 0), 'visite': (0.13, 26, -10), 'villa': (0.11, -54, -4), 'cuisine': (0.12, 56, -4), 'terrasse': (0.12, -50, -6), 'vide': (0.13, 48, 0), 'jetski': (0.12, 40, -6), 'chauffeur': (0.12, -40, -4), 'equipe': (0.11, 34, -6), 'porte2': (0.17, 0, 0), 'poignee': (0.12, 36, -6), 'volant': (0.11, -36, -6)}
for _k,(_z,_x,_y) in NEW.items(): C[_k]=(_z,_x,_y,(540,960),None,'')
IMG={'oran':'../seq/photos/oran.jpg','portoran':'../seq/photos/portoran.jpg'};IMG.update({_k:f'img2/s{_k}_7_00001_.png' for _k in NEW})
CX={'oran':.2,'portoran':.45}
# le texte occupe le bas : le sujet remonte de UP pixels, le vide du bas est un reflet assombri
UP={'bateau': 400, 'poignee': 430, 'cles2': 260, 'dossier': 230, 'tel_nuit': 430, 'europe': 150, 'valise': 180, 'terrasse': 400, 'menage': 320, 'jetski': 280, 'volant': 320, 'villa': 280, 'cuisine': 320, 'vide': 260, 'equipe': 170, 'visite': 360, 'inspect': 120}
def go(k,sec=3.0):
    im=cv2.cvtColor(np.array(__import__('PIL.Image',fromlist=['x']).open(IMG.get(k,f'img/{k}_7.webp')).convert('RGB')),cv2.COLOR_RGB2BGR)
    if k=='occasion':
        m=np.zeros(im.shape[:2],'uint8');h,w=m.shape;cv2.ellipse(m,(int(w*.917),int(h*.491)),(34,20),0,0,360,255,-1);im=cv2.inpaint(im,m,7,cv2.INPAINT_TELEA)
    s=max(W/im.shape[1],H/im.shape[0]);b=cv2.resize(im,None,fx=s,fy=s,interpolation=cv2.INTER_LANCZOS4);y0=(b.shape[0]-H)//2;x0=int((b.shape[1]-W)*CX.get(k,.5));b=b[y0:y0+H,x0:x0+W];b=cv2.addWeighted(b,1.35,cv2.GaussianBlur(b,(0,0),2.2),-.35,0)
    if UP.get(k):
        q=UP[k];b=cv2.copyMakeBorder(b[q:],0,q,0,0,cv2.BORDER_REFLECT);b=(b*np.clip(1-(np.arange(H)-(H-q-330))/420,.12,1)[:,None,None]).astype('uint8')
    d=depth(b);z,px,py,(fx,fy),sun,ef=C[k];n=int(sec*30);r=np.random.default_rng(5);P=np.c_[r.uniform(0,W,46),r.uniform(0,H,46),r.uniform(1.2,5.5,46),r.uniform(-14,14,46),r.uniform(-34,-8,46),r.uniform(0,6,46)]
    lum=b.max(2).astype('f4')/255;os.makedirs(f'clip/{k}',exist_ok=True)
    for i in range(n):
        t=i/30;u=i/(n-1);hx=3*np.sin(t*2.1)+1.5*np.sin(t*4.7);hy=2.5*np.sin(t*1.7+1)
        sc=1.045+z*u*(.35+.95*d);mx=(X-fx)/sc+fx-(px*(u-.5)+hx)*(d-.35);my=(Y-fy)/sc+fy-(py*(u-.5)+hy)*(d-.35)
        if ef=='rideau': w=np.exp(-((X-900)/170)**2)+np.exp(-((X-330)/130)**2);w*=np.clip((Y-330)/500,0,1)*(Y<1350);mx=mx+w*7*np.sin(Y/150-t*2.6+X/90)
        if ef=='rideau2': w=np.clip((300-X)/120,0,1)*np.clip((Y-150)/500,0,1)*(Y<1050);mx=mx+w*6*np.sin(Y/140-t*2.4)
        f=cv2.remap(b,mx.astype('f4'),my.astype('f4'),cv2.INTER_CUBIC,borderMode=cv2.BORDER_REFLECT).astype('f4')
        if sun:
            g=np.exp(-(((X-sun[0])**2+(Y-sun[1])**2)/(2*(330+20*np.sin(t*3))**2)));f+=g[...,None]*np.array([22,70,125])*(.55+.16*np.sin(t*2.3))
        if ef=='balayage': g=np.exp(-((X*.9+Y*.45-(200+1500*u))/120)**2)*lum**1.2;f+=g[...,None]*np.array([90,130,170])
        L=np.zeros((H//2,W//2),'f4')
        for q in P:
            x=(q[0]+q[3]*t)%W;y=(q[1]+q[4]*t)%H;cv2.circle(L,(int(x/2),int(y/2)),int(q[2]),float(.35+.35*np.sin(t*2+q[5])),-1,cv2.LINE_AA)
        L=cv2.resize(cv2.GaussianBlur(L,(0,0),1.8),(W,H));f+=L[...,None]*np.array([80,150,215])*.5
        cv2.imwrite(f'clip/{k}/{i+1:04d}.jpg',np.clip(f,0,255),[1,93])
    print(k,n)
for k in sys.argv[1:]: go(k)
