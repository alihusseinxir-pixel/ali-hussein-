# python film.py ثم: encode.sh <مجلد film> . فيديو للأمام، وفيديو معكوس بضعف السرعة (إطار من كل إطارين)، لكل قياس
set -e; cd /home/user/render; mkdir -p mp4
for m in ${2:-wide tall}; do
  C="-c:v libx264 -preset slow -crf 21 -profile:v high -pix_fmt yuv420p -g 20 -bf 2 -x264-params aq-mode=3 -color_primaries bt709 -color_trc bt709 -colorspace bt709 -color_range tv -movflags +faststart"
  V="scale=out_color_matrix=bt709:out_range=tv:flags=lanczos,format=yuv420p"
  ffmpeg -v error -y -framerate 60 -i out/${m}_film3/%04d.png -vf "$V" $C mp4/$m-a.mp4 &
  ls out/${m}_film3/*.png | sort -r | awk 'NR%2' | sed "s#.*#file '/home/user/render/&'\nduration 0.0166667#" > mp4/$m.txt
  ffmpeg -v error -y -r 60 -f concat -safe 0 -i mp4/$m.txt -vf "$V" -r 60 $C mp4/$m-b.mp4 & wait
  for d in a b; do h=$(sha256sum mp4/$m-$d.mp4 | cut -c1-8); cp mp4/$m-$d.mp4 $1/$m-$d-$h.mp4; echo $m-$d-$h.mp4 $(stat -c%s mp4/$m-$d.mp4) $(ffprobe -v error -count_packets -show_entries stream=nb_read_packets,duration -of csv=p=0 mp4/$m-$d.mp4); done
done
