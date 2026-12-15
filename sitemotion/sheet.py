import sys,glob
from PIL import Image
d=sys.argv[1]
for n,w,c in(('tel',300,8),('pc',640,3)):
    t=[]
    for f in sorted(glob.glob(f"{d}/{n}-*.png")):i=Image.open(f).convert('RGB');i.thumbnail((w,9999));t.append(i)
    h=t[0].height;o=Image.new('RGB',(c*(w+6),-(-len(t)//c)*(h+6)),'red')
    for k,i in enumerate(t):o.paste(i,(k%c*(w+6),k//c*(h+6)))
    o.save(f'{d}/S{n}.png')
