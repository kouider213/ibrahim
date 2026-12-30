# Voix officielle des pubs FIK (choix de Kouider 30/12/2026) : Gemini TTS, voix « Algieba ». Texte SEUL : les consignes seraient lues à voix haute.
import json,urllib.request,base64,wave,sys
E={l.split('=',1)[0]:l.split('=',1)[1].strip().strip('"') for l in open('/root/dzaryx/.env') if '=' in l}
KS=list(dict.fromkeys(k.strip() for k in [E.get('GEMINI_API_KEY')]+(E.get('GEMINI_API_KEYS')or'').split(',') if k and k.strip()))
MODELS=['gemini-3.8-flash-tts']
def pcm(d):
    # 30/12 : Gemini renvoie un vrai fichier WAV avec une signature numérique (C2PA) APRÈS le son. Lue comme du son = grésillement de 0,16 s à la fin (« comme un micro »).
    if d[:4]!=b'RIFF': return d
    p=12
    while p+8<=len(d):
        k,n=d[p:p+4],int.from_bytes(d[p+4:p+8],'little')
        if k==b'data': return d[p+8:p+8+n]
        p+=8+n+(n&1)
    raise ValueError('son absent')
def say(text,out,models=MODELS):
    err=''
    for m in models:
        for k in KS:
            try:
                r=json.load(urllib.request.urlopen(urllib.request.Request(f'https://generativelanguage.googleapis.com/v1beta/models/{m}:generateContent?key={k}',json.dumps({'contents':[{'parts':[{'text':text}]}],'generationConfig':{'responseModalities':['AUDIO'],'speechConfig':{'voiceConfig':{'prebuiltVoiceConfig':{'voiceName':'Algieba'}}}}}).encode(),{'Content-Type':'application/json'}),timeout=100))
                p=pcm(base64.b64decode(r['candidates'][0]['content']['parts'][0]['inlineData']['data']))
                w=wave.open(out,'wb');w.setnchannels(1);w.setsampwidth(2);w.setframerate(24000);w.writeframes(p);w.close();return m,round(len(p)/48000,1)
            except Exception as e:
                b=e.read().decode() if hasattr(e,'read') else '';import re;err+=f"\n{m} {str(e)[:60]} "+' '.join(re.findall(r'"quotaId": "([^"]+)"|"retryDelay": "([^"]+)"',b) and [str(x) for x in re.findall(r'"quotaId": "([^"]+)"|"quotaValue": "([^"]+)"|"retryDelay": "([^"]+)"',b)])
    return 'KO',err
if __name__=='__main__':
    S=json.load(open('scripts.json'));n=sys.argv[1].split(',');print(sys.argv[1],*say('\n\n\n'.join('\n'.join(S[x]) for x in n),'voix/'+'_'.join(n)+'.wav'))
