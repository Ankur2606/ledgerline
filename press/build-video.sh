#!/bin/bash
set -e
cd /downloads/ledgerline/press
AUDIO=/downloads/ledgerline_narration-ca0e2a0b.wav
DUR=$(ffprobe -v error -show_entries format=duration -of default=nw=1:nk=1 "$AUDIO")
FRAMES=$(ls frames/*.jpg | wc -l)
MAIN=$(python3 -c "print(round($FRAMES/3.9, 2))")
END=$(python3 -c "print(round(max(3.0, $DUR - 2.6 - $MAIN + 0.05), 2))")
echo "audio=$DUR frames=$FRAMES main=$MAIN end=$END"
ffmpeg -y -hide_banner -loglevel error \
  -loop 1 -t 2.6 -i cover-1200x630.png \
  -framerate 3.9 -i frames/frame-%05d.jpg \
  -loop 1 -t "$END" -i endcard-1280x800.png \
  -i "$AUDIO" \
  -filter_complex "[0:v]scale=1280:800:force_original_aspect_ratio=decrease,pad=1280:800:(ow-iw)/2:(oh-ih)/2:color=0x08090c,setsar=1,fps=30[a];[1:v]scale=1280:800,setsar=1,fps=30[b];[2:v]scale=1280:800,setsar=1,fps=30[c];[a][b][c]concat=n=3:v=1:a=0,fade=t=in:st=0:d=0.5[v]" \
  -map "[v]" -map 3:a -c:v libx264 -pix_fmt yuv420p -crf 20 -c:a aac -b:a 160k -movflags +faststart -shortest \
  ledgerline-demo.mp4
ffprobe -v error -show_entries format=duration -of default=nw=1:nk=1 ledgerline-demo.mp4
