"""Reprise (06/12) : python -I face_enroll_cli.py <id> <nom> <url> → apprend le visage du client depuis la photo de son passeport.
Affiche le nombre d'échantillons (0 = aucun visage)."""
import importlib.util
import subprocess
import sys
import tempfile
import urllib.request
from pathlib import Path

spec = importlib.util.spec_from_file_location('dzaryx_face', Path(__file__).resolve().parent / 'face.py')
face = importlib.util.module_from_spec(spec)
spec.loader.exec_module(face)
cid, name, url = sys.argv[1:4]
data = urllib.request.urlopen(url, timeout=40).read(25_000_000)
if data[:4] == b'%PDF':
    with tempfile.TemporaryDirectory() as t:
        (Path(t) / 'p.pdf').write_bytes(data)
        subprocess.run(['pdftoppm', '-jpeg', '-r', '150', '-f', '1', '-l', '2', str(Path(t) / 'p.pdf'), str(Path(t) / 'pg')], check=False)
        n = 0
        for pg in sorted(Path(t).glob('pg*.jpg')):
            n = face.enroll_client(cid, name, pg.read_bytes())
            if n:
                break
else:
    n = face.enroll_client(cid, name, data)
print(n)
