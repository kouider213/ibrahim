P=/root/.car-studio-venv/bin/python; for i in "$@"; do $P monte.py son $i; $P niveau.py job/$i/v.mp4 job/$i/nm.wav job/$i/pub_sans_musique.mp4; done
