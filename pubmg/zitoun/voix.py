"""Voix + mots horodatés d'un épisode : python3 zitoun/voix.py ep1"""
import sys,json
from pathlib import Path
H=Path(__file__).resolve().parent; sys.path.insert(0,str(H.parent))
import make
d=H/sys.argv[1]; (d/'vo').mkdir(exist_ok=True); sc=json.loads((d/'scenes.json').read_text())
# Zitoun est une petite voiture : voix un peu plus haute et joyeuse que les autres pubs
make.tone=lambda i,n,s:{'rate':'+6%' if s['type']=='cta' else '+10%','pitch':'+14Hz'}
print(make.voices(d,sc)); make.words(d,sc)
