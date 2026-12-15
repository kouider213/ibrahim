"""python build.py <dossier>  ->  ../agences/public/_m/<slug>/ (site motion) et out/fiche.json (fiche de départ de l'agence)"""
import sys,json,os,glob,io,re,shutil,urllib.request
from PIL import Image
D=sys.argv[1];H=os.path.dirname(os.path.abspath(__file__));S=json.load(open(f'{D}/site.json'));O=f'{D}/out/site';shutil.rmtree(O,ignore_errors=True);os.makedirs(O+'/i')
ff=f'{H}/models/archivo.woff2'
if not os.path.exists(ff):
    q=urllib.request.Request('https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@100..125,400..800&display=swap',headers={'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'})
    css=urllib.request.urlopen(q).read().decode();open(ff,'wb').write(urllib.request.urlopen(re.findall(r'url\((.*?)\)',css.split('/* latin */')[1])[0]).read())
shutil.copy(ff,O+'/i/archivo.woff2')
img={}
rot={c['img']:c['rotate'] for c in S['cars'] if c.get('rotate')}
for n in {c['img'] for c in S['cars']}|{S['wipe']['img']}:
    im=Image.open(f'{D}/media/{n}').convert('RGB')
    if n in rot:im=im.rotate(rot[n],expand=True)
    im.thumbnail((900,1100) if n==S['wipe']['img'] else (760,950));im.save(f'{O}/i/{n}',quality=74,method=6);img[n]='i/'+n
shutil.copy(f"{D}/media/{S['logo']}",O+'/i/');fr={}
for f in sorted(glob.glob(f'{D}/out/f/*.webp')):b=os.path.basename(f);shutil.copy(f,O+'/i/');fr.setdefault(b.split('-')[0],[]).append('i/'+b)
A=f'{H}/../agences/public';M=f'{A}/_m/{S["slug"]}';shutil.rmtree(M,ignore_errors=True);shutil.copytree(O+'/i',M+'/i');shutil.copy(ff,A+'/_t/archivo.woff2')
P=f'/_m/{S["slug"]}/i/';ab=lambda x:json.loads(json.dumps(x).replace('"i/','"'+P))
v={k:x for k,x in S.items() if isinstance(x,str)}
v.update(logo=P+S['logo'],fonts="@font-face{font-family:Archivo;src:url(/_t/archivo.woff2) format('woff2');font-weight:400 800;font-stretch:100% 125%;font-display:swap}",config=json.dumps(S,ensure_ascii=False),images=json.dumps(ab(img)),frames=json.dumps(ab(fr)),js=open(H+'/motion.js').read())
t=open(H+'/template.html').read()
for k,x in v.items():t=t.replace('{{'+k+'}}',x)
assert '{{' not in re.sub(r'<script>[\s\S]*','',t);open(M+'/index.html','w').write(t)
json.dump({**{k:S[k] for k in('slug','name','city','address','hours','phones','map','instagram','tiktok','accent')},'logo':P+S['logo'],'cars':[{'id':c['id'],'name':c['name'],'tag':c['tag'],'info':c['info'],'k':c['k'],'img':P+c['img'],**({'pos':c['pos']} if c.get('pos') else {})} for c in S['cars']]},open(f'{D}/out/fiche.json','w'),ensure_ascii=False)
print('site motion',sum(map(os.path.getsize,glob.glob(M+'/**/*.*',recursive=True)))//1024,'Ko')
open(A+'/_t/espace.html','w').write(open(H+'/espace.html').read().replace('{{js}}',open(H+'/espace.js').read()))
