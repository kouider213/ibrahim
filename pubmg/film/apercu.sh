# apercu.sh <dossier> <id>… : 9 images par pub, réparties sur les scènes
D=$1; shift
for i in "$@"; do echo $i; done | xargs -P3 -I{} sh -c 'n=$(/root/.car-studio-venv/bin/python monte.py prep {} | awk "{print \$2}"); rm -rf job/{}/t; T=$(python3 -c "
n=$n-3.6
print(\",\".join(str(round(.7+i*(n-.7)/9,2)) for i in range(10)))"); timeout 100 node r.cjs {} 0 0 $T >/dev/null 2>&1; ffmpeg -v error -y -framerate 1 -i job/{}/t/%02d.jpg -vf "scale=170:-2,tile=10x1" -frames:v 1 '$D'/ap_{}.jpg'
