# rendu.sh <id>… : images (3 navigateurs maximum), son, deux exports. Reprend où il s'est arrêté.
P=/root/.car-studio-venv/bin/python
for i in "$@"; do n=$($P monte.py prep $i | awk '{print $3}'); for k in 0 1 2; do echo $i $((n*k/3)) $((n*(k+1)/3)); done; done | xargs -P3 -L1 node r.cjs
for i in "$@"; do $P monte.py son $i; $P monte.py final $i; done; echo FIN
