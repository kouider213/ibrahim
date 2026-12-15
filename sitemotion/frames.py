"""Fabrique les images du film au scroll d'un site « motion ».
usage : python frames.py <dossier>   (lit <dossier>/film.json, écrit <dossier>/out/f/<plan>-NNN.webp)
Plans :
  dolly : une PHOTO -> la caméra avance dans une ouverture (porte, vitrine). door = [x0,y0,x1,y1] en 0..1
  clip  : un morceau de VRAIE vidéo. from/to en s, crop = [x0,y0,x1,y1] en 0..1 (pour couper les textes incrustés)
"""
import sys,json,subprocess,tempfile,glob,os
import numpy as np
from PIL import Image,ImageFilter
D=sys.argv[1];J=json.load(open(f'{D}/film.json'));O=f'{D}/out/f';os.makedirs(O,exist_ok=True)
for f in glob.glob(O+'/*'):os.remove(f)
def samp(a,x,y):                       # bilinéaire, bords en miroir
    h,w=a.shape[:2];x=np.abs(x);y=np.abs(y);x=np.where(x>w-1,2*(w-1)-x,x);y=np.where(y>h-1,2*(h-1)-y,y)
    x=np.clip(x,0,w-1.001);y=np.clip(y,0,h-1.001);i=x.astype(int);j=y.astype(int);u=(x-i)[...,None];v=(y-j)[...,None]
    return (a[j,i]*(1-u)+a[j,i+1]*u)*(1-v)+(a[j+1,i]*(1-u)+a[j+1,i+1]*u)*v
def depth(im):
    import onnxruntime as o
    s=o.InferenceSession(os.path.join(os.path.dirname(os.path.abspath(__file__)),'models/depth.onnx'));k=714
    a=np.asarray(im.resize((k,k),3),np.float32)/255;a=((a-[.485,.456,.406])/[.229,.224,.225]).astype(np.float32)
    d=s.run(None,{s.get_inputs()[0].name:a.transpose(2,0,1)[None]})[0].squeeze();d=(d-d.min())/(d.max()-d.min())
    return np.asarray(Image.fromarray((d*255).astype('uint8')).resize(im.size,3),np.float32)/255
def dolly(c):
    im=Image.open(f"{D}/media/{c['src']}").convert('RGB');W,H=im.size;a=np.asarray(im,np.float32);dp=depth(im)
    x0,y0,x1,y1=c['door'];fx,fy=c.get('focus',[(x0+x1)/2,(y0+y1)/2]);fx*=W;fy*=H
    th=c.get('inside',.14);box=np.zeros((H,W));box[int(y0*H):int(y1*H),int(x0*W):int(x1*W)]=1
    m=Image.fromarray((box*255*(dp<th)).astype('uint8')).filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.MinFilter(5)).filter(ImageFilter.GaussianBlur(1.6))
    M=np.asarray(m,np.float32)[...,None]/255
    near=np.asarray(Image.fromarray((np.maximum(dp,th+.02)*255).astype('uint8')).filter(ImageFilter.GaussianBlur(9)),np.float32)/255
    oh=c.get('h',860);ow=round(oh*W/H);X,Y=np.meshgrid(np.linspace(0,W-1,ow),np.linspace(0,H-1,oh))
    for k in range(c['n']):
        t=k/(c['n']-1);e=t*t*(1.9-.9*t);z=1+(c.get('zoom',3.2)-1)*e
        # façade : le sol proche avance plus vite que le mur (relief), intérieur plus lent (parallaxe)
        sx=fx+(X-fx)/z;sy=fy+(Y-fy)/z
        n=samp(near[...,None],sx,sy)[...,0];zz=z*(1+1.1*(n-.2)*(z-1)/z*.6);sx=fx+(X-fx)/zz;sy=fy+(Y-fy)/zz
        zi=1+(z-1)*c.get('parallax',.72)
        F=samp(a,sx,sy);mm=samp(M,sx,sy);I=samp(a,fx+(X-fx)/zi,fy+(Y-fy)/zi)
        R=F*(1-mm)+I*mm;Image.fromarray(R.clip(0,255).astype('uint8')).save(f"{O}/{c['id']}-{k:03d}.webp",quality=c.get('q',62),method=5)
def clip(c):
    x0,y0,x1,y1=c.get('crop',[0,0,1,1]);T=tempfile.mkdtemp();w=c.get('w',640);fps=(c['n']-1)/(c['to']-c['from'])
    vf=f"fps={fps},crop=iw*{x1-x0}:ih*{y1-y0}:iw*{x0}:ih*{y0},hqdn3d=1.5:1.5:3:3,scale={w}:-2:flags=lanczos,unsharp=5:5:.5"
    if c.get('grade'):vf+=','+c['grade']
    subprocess.run(['ffmpeg','-v','error','-ss',str(c['from']),'-i',f"{D}/media/{c['src']}",'-vf',vf,'-frames:v',str(c['n']),T+'/%03d.png'],check=True)
    fs=sorted(glob.glob(T+'/*.png'))
    for k,f in enumerate(fs):Image.open(f).convert('RGB').save(f"{O}/{c['id']}-{k:03d}.webp",quality=c.get('q',62),method=5)
for c in J['shots']:
    dict(dolly=dolly,clip=clip)[c['type']](c);fs=glob.glob(f"{O}/{c['id']}-*");print(c['id'],len(fs),sum(map(os.path.getsize,fs))//1024,'Ko',Image.open(fs[0]).size)
