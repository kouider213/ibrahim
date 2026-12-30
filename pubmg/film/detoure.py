# Détourage d'une voiture (isnet, local) -> car/<nom>.png recadré au plus juste. Pixels de la vraie photo, jamais redessinés.
import cv2,numpy as np,onnxruntime as o,sys,os
so=o.SessionOptions();so.intra_op_num_threads=3
s=o.InferenceSession('/root/.rembg/models/isnet-general-use/isnet-general-use.onnx',so)
for f in sys.argv[1:]:
    im=cv2.imread(f);h,w=im.shape[:2];x=cv2.cvtColor(cv2.resize(im,(1024,1024),interpolation=cv2.INTER_AREA),cv2.COLOR_BGR2RGB).astype('f4');x=x/max(x.max(),1)-.5
    m=s.run(None,{s.get_inputs()[0].name:x.transpose(2,0,1)[None]})[0][0,0];m=(m-m.min())/(np.ptp(m)+1e-6);m=cv2.resize(m,(w,h),interpolation=cv2.INTER_CUBIC)
    b=(m>.5).astype('uint8');n,l,st,c=cv2.connectedComponentsWithStats(b);k=1+np.argmax(st[1:,4]);keep=cv2.dilate((l==k).astype('uint8'),np.ones((5,5)))
    ff=(1-(l==k).astype('uint8'));n2,l2,s2,_=cv2.connectedComponentsWithStats(ff)
    hole=np.zeros_like(b)
    for i in range(1,n2):
        a=s2[i]
        if a[0]>0 and a[1]>0 and a[0]+a[2]<w and a[1]+a[3]<h: hole[l2==i]=1
    m=np.clip((m-.25)/.55,0,1)*keep;m=np.maximum(m,hole.astype('f4'));m=np.clip(cv2.erode(m,np.ones((3,3))),0,1);m=cv2.GaussianBlur(m,(0,0),.8)
    ys,xs=np.where(m>.3);x0,x1,y0,y1=xs.min(),xs.max()+1,ys.min(),ys.max()+1
    out=np.dstack([im,(m*255).astype('uint8')])[y0:y1,x0:x1];k=1040/out.shape[1];out=cv2.resize(out,None,fx=k,fy=k,interpolation=cv2.INTER_LANCZOS4 if k>1 else cv2.INTER_AREA)
    n=os.path.splitext(os.path.basename(f))[0];cv2.imwrite(f'car/{n}.png',out);print(n,out.shape,'bord' if x0<3 or x1>w-3 else '',flush=True)
