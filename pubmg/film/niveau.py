# niveau.py <video muette> <son.wav> <sortie.mp4> : volume -14 LUFS par un gain FIXE + limiteur (loudnorm en une passe remontait le souffle et les « s » à la fin)
import sys,subprocess,re
v,a,o=sys.argv[1:4]
e=subprocess.run(['ffmpeg','-hide_banner','-i',a,'-af','ebur128','-f','null','-'],capture_output=True,text=True).stderr
g=-13.6-float(re.findall(r'I:\s+(-?[\d.]+) LUFS',e)[-1])
subprocess.run(['ffmpeg','-v','error','-y','-i',v,'-i',a,'-map','0:v','-map','1:a','-c:v','copy','-af',f'volume={g:.2f}dB,alimiter=limit=0.86:attack=4:release=90:level=false,aresample=48000','-c:a','aac','-b:a','192k','-shortest','-movflags','+faststart',o],check=True)
