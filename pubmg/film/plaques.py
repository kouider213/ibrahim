# plaques.py [aperçu.jpg] : plaques neutres (sans numéro) sur les voitures détourées ; originaux dans avant/car
import cv2,numpy as np,sys
O={'berlingo':(550,632),'clio4diesel':(331,698),'clio4essence':(167,848),'clio5alpine':(209,779),'clio5diesel':(494,821),'creta':(151,692),'daciaduster':(252,635),'fiat500':(153,646),'fiat500x':(406,711),'i10':(590,515),'jogger':(525,634),'renaultduster':(256,619),'sandero':(575,408)}
Q={'berlingo':[(164,133),(489,107),(476,183),(149,213)],'clio4diesel':[(87,123),(561,113),(549,197),(85,207)],'clio4essence':[(83,83),(567,151),(561,241),(83,175)],'clio5alpine':[(81,81),(564,145),(558,236),(79,174)],'clio5diesel':[(151,147),(523,92),(507,161),(133,223)],'creta':[(89,63),(560,159),(554,243),(89,151)],'daciaduster':[(71,103),(571,133),(563,223),(71,193)],'fiat500':[(85,87),(570,143),(566,232),(85,175)],'fiat500x':[(99,105),(560,113),(546,211),(80,205)],'i10':[(178,143),(470,90),(460,161),(171,217)],'jogger':[(141,131),(514,94),(502,187),(131,231)],'renaultduster':[(87,125),(566,137),(562,223),(89,206)],'sandero':[(175,133),(468,120),(460,193),(173,201)]}
P={k:np.float32(q)*.75+O[k] for k,q in Q.items()};P['cliocampus']=np.float32([(249,236),(330,219),(331,242),(250,259)])*1040/375
o=[]
for k,q in P.items():
    i=cv2.imread(f"avant/car/{k}.png",-1);q=np.float32(q);H,W=i.shape[:2]
    M=cv2.getPerspectiveTransform(np.float32([(0,0),(520,0),(520,110),(0,110)]),q)
    s=cv2.warpPerspective(i[...,:3],M,(520,110),flags=cv2.WARP_INVERSE_MAP|cv2.INTER_LINEAR)
    v=float(np.clip(np.percentile(s.max(2),75),150,232));p=np.full((110,520,3),v,'float32')*np.linspace(1.03,.93,110)[:,None,None]*np.linspace(1,.96,520)[None,:,None]
    p=np.clip(p,0,245).astype('uint8');cv2.rectangle(p,(5,5),(514,104),(int(v*.62),)*3,2,cv2.LINE_AA)
    w=cv2.warpPerspective(p,M,(W,H),flags=cv2.INTER_AREA,borderMode=cv2.BORDER_REPLICATE)
    m=np.zeros((H*4,W*4),'uint8');cv2.fillPoly(m,[np.round(q*4).astype(int)],255);m=cv2.GaussianBlur(cv2.resize(m,(W,H),interpolation=cv2.INTER_AREA),(3,3),0)[...,None]/255.
    i[...,:3]=np.round(i[...,:3]*(1-m)+w*m).astype('uint8');cv2.imwrite(f'car/{k}.png',i)
    x,y=q.mean(0).astype(int);a=i[...,3:]/255.;z=(i[...,:3]*a+60*(1-a)).astype('uint8');o.append(cv2.copyMakeBorder(cv2.resize(z,(480,int(H*480/W))),0,max(0,480-int(H*480/W)),0,0,0)[:480])
while len(o)%5:o.append(o[0]*0)
if sys.argv[1:]:cv2.imwrite(sys.argv[1],cv2.vconcat([cv2.hconcat(o[j:j+5]) for j in range(0,len(o),5)]))
