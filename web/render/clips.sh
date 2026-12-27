# clips.sh <مجلد film>: مقاطع الموبايل، مقطع لكل مشهد (أرقام الإطارات من out/tall_film3) + صورة أول ونهاية كل مقطع، وصور وقفات الكمبيوتر
set -e; cd /home/user/render; mkdir -p mp4/c
i=1; for r in 95:175 175:384 465:559 664:763; do
  a=${r%:*}; b=${r#*:}
  ffmpeg -v error -y -framerate 60 -start_number $a -i out/tall_film3/%04d.png -frames:v $((b-a+1)) -vf "scale=out_color_matrix=bt709:out_range=tv:flags=lanczos,format=yuv420p" -c:v libx264 -preset slow -crf 20 -profile:v high -pix_fmt yuv420p -g 30 -bf 2 -x264-params aq-mode=3 -color_primaries bt709 -color_trc bt709 -colorspace bt709 -color_range tv -movflags +faststart mp4/c/$i.mp4
  h=$(sha256sum mp4/c/$i.mp4 | cut -c1-8); cp mp4/c/$i.mp4 $1/act$i-$h.mp4
  convert out/tall_film3/$(printf %04d $a).png -quality 84 $1/act$i-from.webp; convert out/tall_film3/$(printf %04d $b).png -quality 84 $1/act$i-to.webp
  i=$((i+1)); done
i=1; for f in 0175 0385 0559 0763; do convert out/wide_film3/$f.png -quality 84 $1/stop$i.webp; i=$((i+1)); done
