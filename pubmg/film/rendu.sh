# rendu.sh <id>… : images, son, deux exports. 02/01 : un seul navigateur à la fois, et on reprend jusqu'à ce que TOUT soit rendu
# (avant : mémoire basse = film incomplet → la pub repartait dans l'ancien style).
P=/root/.car-studio-venv/bin/python
for i in "$@"; do n=$($P monte.py prep $i | awk '{print $3}')
 for k in $(seq 60); do node r.cjs $i 0 $n; [ $(ls job/$i/out | wc -l) -ge $n ] && break; sleep 5; done
 $P monte.py son $i; $P monte.py final $i; done; echo FIN
