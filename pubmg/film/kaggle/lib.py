import subprocess,sys,time,os,json,urllib.request,glob,shutil
T0=time.time()
def log(*a): print(round(time.time()-T0),*a,flush=True)
def sh(c): 
    r=subprocess.run(c,shell=True,capture_output=True,text=True)
    if r.returncode: log('SH KO',c[:80],(r.stdout+r.stderr)[-1500:])
    return r
R='/tmp/ComfyUI'; HF='https://huggingface.co/'
sh(f'git clone --depth 1 https://github.com/comfyanonymous/ComfyUI {R}')
sh(f'git clone --depth 1 https://github.com/city96/ComfyUI-GGUF {R}/custom_nodes/ComfyUI-GGUF')
sh(f"grep -viE '^(torch|torchvision|torchaudio)([ =<>~]|$)' {R}/requirements.txt > /tmp/r.txt; pip install -q -r /tmp/r.txt gguf aria2")
r=subprocess.run([sys.executable,'-c','import torchsde,einops,transformers,safetensors,aiohttp,av,kornia,spandrel,gguf,comfy_aimdo'],capture_output=True,text=True)
if r.returncode: raise SystemExit('module manquant : '+r.stderr[-300:])
def dl(kind,url):
    d=f'{R}/models/{kind}'; os.makedirs(d,exist_ok=True); n=url.split('/')[-1]
    sh(f"curl -sL --retry 4 -o {d}/{n} {HF}{url}"); log(n,round(os.path.getsize(f'{d}/{n}')/1e9,2),'Go'); return n
def start(gpu,port):
    p=subprocess.Popen([sys.executable,'main.py','--port',str(port),'--disable-auto-launch','--output-directory','/kaggle/working','--cuda-device',str(gpu)],cwd=R,stdout=open(f'/tmp/c{gpu}.log','w'),stderr=subprocess.STDOUT)
    for _ in range(150):
        try: urllib.request.urlopen(f'http://127.0.0.1:{port}/system_stats',timeout=3); log('comfy',gpu); return p
        except Exception: time.sleep(2)
    print(open(f'/tmp/c{gpu}.log').read()[-3000:]); raise SystemExit('comfy KO')
def run(port,g,name):
    t=time.time()
    try: i=json.load(urllib.request.urlopen(urllib.request.Request(f'http://127.0.0.1:{port}/prompt',json.dumps({'prompt':g}).encode(),{'Content-Type':'application/json'})))['prompt_id']
    except urllib.error.HTTPError as e: log('PROMPT KO',e.read().decode()[:1500]); return
    while True:
        h=json.load(urllib.request.urlopen(f'http://127.0.0.1:{port}/history/{i}'))
        if i in h:
            s=h[i]['status']; log(name,s['status_str'],round(time.time()-t),'s')
            if s['status_str']!='success': log(json.dumps(s['messages'])[-1500:])
            return
        time.sleep(2)
N=lambda c,**k:{'class_type':c,'inputs':k}
