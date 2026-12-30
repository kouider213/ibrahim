Z='Comfy-Org/z_image_turbo/resolve/main/split_files/'
from concurrent.futures import ThreadPoolExecutor as TP
with TP(3) as ex: list(ex.map(lambda a:dl(*a),[('diffusion_models',Z+'diffusion_models/z_image_turbo_bf16.safetensors'),('text_encoders',Z+'text_encoders/qwen_3_4b.safetensors'),('vae',Z+'vae/ae.safetensors')]))
def graph(p,seed,name): return {'1':N('UNETLoader',unet_name='z_image_turbo_bf16.safetensors',weight_dtype='default'),'2':N('CLIPLoader',clip_name='qwen_3_4b.safetensors',type='lumina2',device='default'),'3':N('VAELoader',vae_name='ae.safetensors'),
'4':N('CLIPTextEncode',clip=['2',0],text=p),'5':N('ConditioningZeroOut',conditioning=['4',0]),'6':N('EmptySD3LatentImage',width=720,height=1280,batch_size=1),'7':N('ModelSamplingAuraFlow',model=['1',0],shift=3.0),
'8':N('KSampler',model=['7',0],positive=['4',0],negative=['5',0],latent_image=['6',0],seed=seed,steps=9,cfg=1.0,sampler_name='res_multistep',scheduler='simple',denoise=1.0),'9':N('VAEDecode',samples=['8',0],vae=['3',0]),'10':N('SaveImage',images=['9',0],filename_prefix=name)}
start(0,8188)
for s in SEEDS:
    for k,p in P.items(): run(8188,graph(p,s,f's{k}_{s}'),f's{k}_{s}')
print(open('/tmp/c0.log').read()[-1500:])
