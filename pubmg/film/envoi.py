# envoi.py <id> "<message>" : vidéo sans musique + description TikTok (legendes/<id>.txt) sur le Telegram de Kouider. Ne publie rien.
import sys,os,shutil,time,tempfile
O='/root/dzaryx/tgcall/outbox/';i,msg=sys.argv[1:3];n=str(int(time.time()));T=tempfile.mkdtemp(dir='/root/dzaryx/tgcall')
def put(f): os.rename(f'{T}/{f}',O+f)
shutil.copy(f'job/{i}/pub_sans_musique.mp4',f'{T}/{n}1.pub.mp4');open(f'{T}/{n}1.pub.txt','w').write(msg);put(f'{n}1.pub.mp4');put(f'{n}1.pub.txt')
for _ in range(60):
    if not os.path.exists(O+f'{n}1.pub.txt'): break
    time.sleep(1)
l=f'legendes/{i}.txt'
if os.path.exists(l): open(f'{T}/{n}2.txt','w').write(open(l).read());put(f'{n}2.txt')
os.rmdir(T);print('envoyé' if not os.path.exists(O+f'{n}1.pub.txt') else 'EN ATTENTE',i)
