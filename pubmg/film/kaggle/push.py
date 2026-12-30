import sys,json,urllib.request
KT=[l.split('=',1)[1].strip().strip('"') for l in open('/root/dzaryx/.env') if l.startswith('KAGGLE_API_TOKEN=')][0]
KU=[l.split('=',1)[1].strip().strip('"') for l in open('/root/dzaryx/.env') if l.startswith('KAGGLE_USERNAME=')][0]
def api(p,b=None): return json.load(urllib.request.urlopen(urllib.request.Request('https://www.kaggle.com/api/v1/'+p,json.dumps(b).encode() if b else None,{'Authorization':'Bearer '+KT,'Content-Type':'application/json'}),timeout=60))
if __name__=='__main__':
    slug,*files=sys.argv[1:]; code='\n'.join(open(f).read() for f in files)
    print(api('kernels/push',{'slug':KU+'/'+slug,'newTitle':slug,'text':code,'language':'python','kernelType':'script','isPrivate':True,'enableGpu':True,'enableTpu':False,'enableInternet':True,'machineShape':'NvidiaTeslaT4','datasetDataSources':[],'competitionDataSources':[],'kernelDataSources':[],'modelDataSources':[],'categoryIds':[]}))
