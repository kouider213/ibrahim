# verif.py <dossier images> <id>… : durée, volume, fin silencieuse, planche d'images
import subprocess as s,re,sys
S=sys.argv[1]
for i in sys.argv[2:]:
    v=f'job/{i}/pub_sans_musique.mp4'
    d=s.run(['ffprobe','-v','error','-show_entries','stream=duration','-of','csv=p=0',v],capture_output=True,text=True).stdout.split()
    e=s.run(['ffmpeg','-hide_banner','-i',v,'-vn','-af','ebur128=peak=true','-f','null','-'],capture_output=True,text=True).stderr
    h=s.run(['ffmpeg','-hide_banner','-sseof','-1.5','-i',v,'-vn','-af','highpass=f=4000,silencedetect=n=-50dB:d=0.3','-f','null','-'],capture_output=True,text=True).stderr
    s.run(['ffmpeg','-v','error','-y','-i',v,'-vf','fps=1,scale=130:-2,tile=16x1','-frames:v','1',f'{S}/x_{i}.jpg'])
    print(i,d,re.findall(r'I:\s+(\S+) LUFS',e)[-1],re.findall(r'Peak:\s+(\S+)',e)[-1],'fin muette' if 'silence_start' in h else 'BRUIT À LA FIN')
