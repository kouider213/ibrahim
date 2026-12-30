# attend la fin d'un calcul Kaggle : attend.sh <nom>
cd /root/dzaryx/pubmg/film/kaggle
for i in $(seq 200); do s=$(python3 -c "
import push,sys;print(push.api('kernels/status?userName='+push.KU+'&kernelSlug='+sys.argv[1])['status'])" $1 2>/dev/null); case "$s" in complete|error|cancel*) echo "$1 $s"; exit;; esac; sleep 60; done; echo "$1 toujours $s"
