"""python build.py <dossier>  ->  ../agences/public/_m/<slug>/ (site motion) et out/fiche.json (fiche de départ de l'agence)"""
import sys,json,os,glob,io,re,shutil,subprocess,urllib.request
from PIL import Image
D=sys.argv[1];H=os.path.dirname(os.path.abspath(__file__));S=json.load(open(f'{D}/site.json'));O=f'{D}/out/site';shutil.rmtree(O,ignore_errors=True);os.makedirs(O+'/i')
ff=f'{H}/models/archivo.woff2'
if not os.path.exists(ff):
    q=urllib.request.Request('https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@100..125,400..800&display=swap',headers={'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'})
    css=urllib.request.urlopen(q).read().decode();open(ff,'wb').write(urllib.request.urlopen(re.findall(r'url\((.*?)\)',css.split('/* latin */')[1])[0]).read())
shutil.copy(ff,O+'/i/archivo.woff2')
img={}
rot={c['img']:c['rotate'] for c in S['cars'] if c.get('rotate')}
for n in {c['img'] for c in S['cars']}|{m for c in S['cars'] for m in c.get('more',[])}|{S['wipe']['img']}:
    im=Image.open(f'{D}/media/{n}').convert('RGB')
    if n in rot:im=im.rotate(rot[n],expand=True)
    im.thumbnail((900,1100) if n==S['wipe']['img'] else (760,950));im.save(f'{O}/i/{n}',quality=74,method=6);img[n]='i/'+n
shutil.copy(f"{D}/media/{S['logo']}",O+'/i/');fr={}
for f in sorted(glob.glob(f'{D}/out/f/*.webp')):b=os.path.basename(f);shutil.copy(f,O+'/i/');fr.setdefault(b.split('-')[0],[]).append('i/'+b)
A=f'{H}/../agences/public';M=f'{A}/_m/{S["slug"]}';shutil.rmtree(M,ignore_errors=True);shutil.copytree(O+'/i',M+'/i');shutil.copy(ff,A+'/_t/archivo.woff2')
P=f'/_m/{S["slug"]}/i/';ab=lambda x:json.loads(json.dumps(x).replace('"i/','"'+P))
# icône : le logo sur fond noir ; police arabe ; showroom 3D
lg=Image.open(f"{D}/media/{S['logo']}").convert('RGBA');ic=Image.new('RGB',(180,180),'#0b0b0c');bx=S.get('iconCrop');lq=lg.crop([int(bx[0]*lg.width),int(bx[1]*lg.height),int(bx[2]*lg.width),int(bx[3]*lg.height)]) if bx else lg;lq=lq.crop(lq.getbbox());lq.thumbnail((150,150));ic.paste(lq,((180-lq.width)//2,(180-lq.height)//2),lq);ic.save(M+'/i/icon.png')
kf=f'{H}/models/kufi.woff2'
if not os.path.exists(kf):
    q=urllib.request.Request('https://fonts.googleapis.com/css2?family=Noto+Kufi+Arabic:wght@400..800&display=swap',headers={'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'})
    css=urllib.request.urlopen(q).read().decode();open(kf,'wb').write(urllib.request.urlopen(re.findall(r'url\((.*?)\)',css.split('/* arabic */')[1])[0]).read())
shutil.copy(kf,A+'/_t/kufi.woff2')
R=S.get('showroom');s3d=nav=cred='';TR={**json.load(open(f'{H}/i18n.json')),**S.get('tr',{})}
if R:
    import hashlib
    subprocess.run(['npx','esbuild','showroom.js','--bundle','--format=esm','--minify','--legal-comments=eof',f'--outfile={A}/_t/showroom.js'],cwd=H+'/showroom',check=True,capture_output=True)
    h=lambda f:hashlib.sha1(open(f,'rb').read()).hexdigest()[:8];g=f"{D}/media/{R['model']}";shutil.copy(g,M+'/i/')
    R.update(js='/_t/showroom.js?'+h(A+'/_t/showroom.js'),src=P+R['model']+'?'+h(g),bytes=os.path.getsize(g),logo=P+S['logo'])
    for n in('pc','tel'):
        if os.path.exists(f'{D}/media/3d-{n}.webp'):shutil.copy(f'{D}/media/3d-{n}.webp',M+'/i/')
    nav=f'<a href="#s3d" data-t="{R["nav"]}"></a>'
    bt=lambda i,t,x='':f'<button id="{i}" data-t="{t}" {x}></button>'
    s3d=f'<section id="s3d"><div class="st"><picture><source media="(max-aspect-ratio:1/1)" srcset="{P}3d-tel.webp"><img class="po" loading="lazy" src="{P}3d-pc.webp" alt="{S["cars"][[c["id"] for c in S["cars"]].index(R["car"])]["name"]}"></picture><div class="bs"></div><div class="dr" id="dr"><svg width="44" height="18" viewBox="0 0 44 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M8 3 2 9l6 6M36 3l6 6-6 6M2 9h40"/></svg><span data-t="Glissez pour tourner"></span></div><div class="ct">{bt("ph3","Phares",chr(97)+"ria-pressed=false")}{bt("do3","Portes","aria-pressed=false")}{bt("in3","S’installer")}</div></div></section>'
    c=R['credit'];cred=f' 3D : « <a href="{c["url"]}" rel="noopener" target="_blank">{c["title"]}</a> » par {c["by"]}, <a href="https://creativecommons.org/licenses/by/4.0/deed.fr" rel="noopener" target="_blank">CC BY 4.0</a>, modifié.'
ld={'@context':'https://schema.org','@type':'AutoRental','name':S['name'],'address':S['address'],'telephone':S['phones'],'openingHours':'Mo-Su 00:00-23:59' if '24' in S['hours'] else None,'sameAs':[S[k] for k in('instagram','tiktok') if S.get(k)]}
v={k:x for k,x in S.items() if isinstance(x,str)}
v.update(icon=P+'icon.png',poster=P+'3d-pc.webp',ld=json.dumps({k:x for k,x in ld.items() if x},ensure_ascii=False),tr=json.dumps(TR,ensure_ascii=False),s3d=s3d,nav3d=nav,credit=cred,phone=S['phones'][0])
v.update(logo=P+S['logo'],fonts="@font-face{font-family:Archivo;src:url(/_t/archivo.woff2) format('woff2');font-weight:400 800;font-stretch:100% 125%;font-display:swap}@font-face{font-family:Kufi;src:url(/_t/kufi.woff2) format('woff2');font-weight:400 800;font-display:swap;unicode-range:U+0600-06FF,U+FB50-FDFF,U+FE70-FEFC}",config=json.dumps({k:x for k,x in S.items() if k!='tr'},ensure_ascii=False),images=json.dumps(ab(img)),frames=json.dumps(ab(fr)),js=open(H+'/motion.js').read())
t=open(H+'/template.html').read()
for k,x in v.items():t=t.replace('{{'+k+'}}',x)
assert '{{' not in re.sub(r'<script>[\s\S]*','',t);open(M+'/index.html','w').write(t)
json.dump({**{k:S[k] for k in('slug','name','city','address','hours','phones','map','instagram','tiktok','accent')},'logo':P+S['logo'],'cars':[{'id':c['id'],'name':c['name'],'tag':c['tag'],'info':c['info'],'k':c['k'],'img':P+c['img'],**({'pos':c['pos']} if c.get('pos') else {})} for c in S['cars']]},open(f'{D}/out/fiche.json','w'),ensure_ascii=False)
print('site motion',sum(map(os.path.getsize,glob.glob(M+'/**/*.*',recursive=True)))//1024,'Ko')
open(A+'/_t/espace.html','w').write(open(H+'/espace.html').read().replace('{{js}}',open(H+'/espace.js').read()))
