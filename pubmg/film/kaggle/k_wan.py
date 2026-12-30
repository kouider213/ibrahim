import base64
from concurrent.futures import ThreadPoolExecutor as TP
W='Comfy-Org/Wan_2.2_ComfyUI_Repackaged/resolve/main/split_files/'; Q='QuantStack/Wan2.2-I2V-A14B-GGUF/resolve/main/'
L='wan2.2_i2v_lightx2v_4steps_lora_v1_%s_noise.safetensors'
with TP(4) as ex: list(ex.map(lambda a:dl(*a),[('unet',Q+'HighNoise/Wan2.2-I2V-A14B-HighNoise-Q5_K_M.gguf'),('unet',Q+'LowNoise/Wan2.2-I2V-A14B-LowNoise-Q5_K_M.gguf'),('loras',W+'loras/'+L%'high'),('loras',W+'loras/'+L%'low'),
 ('text_encoders',W+'text_encoders/umt5_xxl_fp8_e4m3fn_scaled.safetensors'),('vae',W+'vae/wan_2.1_vae.safetensors'),('upscale_models','Comfy-Org/Real-ESRGAN_repackaged/resolve/main/RealESRGAN_x2plus.safetensors')]))
NEG='text, letters, subtitles, watermark, morphing, melting, extra limbs, extra wheels, deformed face, changing colors, flicker, jump cut, static image, low quality'
def graph(k,p,seed,frames,name):
    g={'c':N('CLIPLoader',clip_name='umt5_xxl_fp8_e4m3fn_scaled.safetensors',type='wan',device='default'),'v':N('VAELoader',vae_name='wan_2.1_vae.safetensors'),'i':N('LoadImage',image=f'{k}.jpg'),
    'pos':N('CLIPTextEncode',clip=['c',0],text=p),'neg':N('CLIPTextEncode',clip=['c',0],text=NEG),
    'w':N('WanImageToVideo',positive=['pos',0],negative=['neg',0],vae=['v',0],start_image=['i',0],width=480,height=832,length=frames,batch_size=1)}
    for t,f in (('h','high'),('l','low')):
        g[t+'u']=N('UnetLoaderGGUF',unet_name=f'Wan2.2-I2V-A14B-{f.capitalize()}Noise-Q5_K_M.gguf'); g[t+'l']=N('LoraLoaderModelOnly',model=[t+'u',0],lora_name=L%f,strength_model=1.0); g[t+'m']=N('ModelSamplingSD3',model=[t+'l',0],shift=5.0)
    ks=lambda m,lat,noise,a,b,left:N('KSamplerAdvanced',model=[m,0],add_noise=noise,noise_seed=seed,steps=4,cfg=1.0,sampler_name='euler',scheduler='simple',positive=['w',0],negative=['w',1],latent_image=lat,start_at_step=a,end_at_step=b,return_with_leftover_noise=left)
    g['k1']=ks('hm',['w',2],'enable',0,2,'enable'); g['k2']=ks('lm',['k1',0],'disable',2,4,'disable')
    g['d']=N('VAEDecodeTiled',samples=['k2',0],vae=['v',0],tile_size=256,overlap=64,temporal_size=64,temporal_overlap=8)
    g['um']=N('UpscaleModelLoader',model_name='RealESRGAN_x2plus.safetensors'); g['up']=N('ImageUpscaleWithModel',upscale_model=['um',0],image=['d',0])
    g['cv']=N('CreateVideo',images=['up',0],fps=16.0); g['sv']=N('SaveVideo',video=['cv',0],filename_prefix=name,format='mp4',codec='h264'); return g
os.makedirs(f'{R}/input',exist_ok=True)
for k,b in IMGS.items(): open(f'{R}/input/{k}.jpg','wb').write(base64.b64decode(b))
start(0,8188)
for k,p,seed,fr in SHOTS:
    run(8188,graph(k,p,seed,fr,f'v{k}_{seed}'),f'v{k}_{seed}'); log(glob.glob('/kaggle/working/v*'))
print(open('/tmp/c0.log').read()[-1500:])
