# Retrouve SA musique : sa vidéo (voix + musique) moins notre version sans musique, fréquence par fréquence.
import subprocess,numpy as np,wave
NF=2048;HO=512;WI=np.hanning(NF+1)[:-1]
def stft(a,*_,**k): a=np.pad(a,(NF,NF));n=(len(a)-NF)//HO;return 0,0,np.array([np.fft.rfft(a[i*HO:i*HO+NF]*WI) for i in range(n)]).T
def istft(R,*_,**k):
    n=R.shape[1];o=np.zeros(n*HO+NF);z=np.zeros_like(o)
    for i in range(n): o[i*HO:i*HO+NF]+=np.fft.irfft(R[:,i])*WI;z[i*HO:i*HO+NF]+=WI**2
    return 0,(o/z.clip(1e-3))[NF:]
SR=44100
def L(f): return np.frombuffer(subprocess.run(['ffmpeg','-v','error','-i',f,'-f','f32le','-ac','1','-ar',str(SR),'-'],capture_output=True,check=True).stdout,'f4').astype(float)
M={'33630370':'mix-proprio-loin','6627c241':'import-reve','70e51c25':'mix-tout','cef3ea30':'mix-import-golf','80e76452':'import-choix','fb27af91':'import-europe','ba939f08':'import-retour'}
for i,c in M.items():
    a=L(f'/root/backups/storage/videos/rushes/2026-12-28/{i}-pro.mp4');b=L(f'/root/dzaryx/pubmg/job_camp_{c}/pub_sans_musique.mp4')
    F=1<<21;x=np.fft.irfft(np.fft.rfft(a,F)*np.conj(np.fft.rfft(b,F)),F);k=int(np.argmax(x));k=k-F if k>F//2 else k
    b=b[-k:] if k<0 else np.r_[np.zeros(k),b];n=min(len(a),len(b));a=a[:n];b=b[:n]
    _,_,A=stft(a,SR,nperseg=2048,noverlap=1536);_,_,B=stft(b,SR,nperseg=2048,noverlap=1536)
    # gain complexe par fréquence (égaliseur + niveau), estimé là où la voix domine
    w=np.abs(B)**2;g=(A*np.conj(B)).sum(1)/(w.sum(1)+1e-9);g=np.convolve(g.real,np.ones(5)/5,'same')+1j*np.convolve(g.imag,np.ones(5)/5,'same')
    R=A-g[:,None]*B
    # nettoyage : là où la voix était bien plus forte que le reste, on plafonne au niveau habituel de la musique à cette fréquence
    lim=np.percentile(np.abs(R),60,axis=1,keepdims=True)*1.6;q=np.abs(R);hot=np.abs(g[:,None]*B)>2.5*lim;R=np.where(hot&(q>lim),R/q.clip(1e-9)*lim,R)
    _,r=istft(R,SR,nperseg=2048,noverlap=1536);r=r[:n];s=np.sqrt((a**2).mean());print(i,round(n/SR,2),'reste/total dB',round(20*np.log10(np.sqrt((r**2).mean())/s),1))
    r=r/abs(r).max()*.8;w=wave.open(f'musique/{i}.wav','wb');w.setnchannels(1);w.setsampwidth(2);w.setframerate(SR);w.writeframes((r*32767).astype('<i2').tobytes());w.close()
