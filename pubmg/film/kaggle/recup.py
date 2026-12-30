# recup.py <kernel> <dossier> <motif> : télécharge les sorties d'un calcul Kaggle
import push,sys,re,os,urllib.request
from concurrent.futures import ThreadPoolExecutor as T
k,d,m=sys.argv[1:4];os.makedirs(d,exist_ok=True);tok='';L=[]
while True:
    r=push.api(f'kernels/output?userName={push.KU}&kernelSlug={k}'+(f'&pageToken={tok}' if tok else ''));L+=r.get('files',[]);tok=r.get('nextPageToken') or ''
    if not tok: break
def g(f):
    n=os.path.basename(f['fileName'])
    if not re.search(m,n): return
    open(f'{d}/{n}','wb').write(urllib.request.urlopen(f['url'],timeout=60).read());return n
print(len(L),[x for x in T(6).map(g,L) if x])
