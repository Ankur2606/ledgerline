#!/bin/bash
set -e
cd /downloads/ledgerline/press
F=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf
fc() { echo "drawtext=fontfile=$F:textfile=$1:fontcolor=$2:fontsize=26:x=56:y=742:enable='between(t,$3,$4)'"; }
FILTER="[0:v]scale=1280:800:force_original_aspect_ratio=decrease,pad=1280:800:(ow-iw)/2:(oh-ih)/2:color=0x08090c,setsar=1,fps=30[a];[1:v]scale=1280:800,setsar=1,fps=30[b];[a][b]concat=n=2:v=1:a=0"
FILTER="$FILTER,drawbox=x=0:y=704:w=1280:h=96:color=0x08090c@0.72:t=fill:enable='between(t,2.6,16)'"
FILTER="$FILTER,$(fc caps/c1.txt 0xe9eef5 3.2 7.0)"
FILTER="$FILTER,$(fc caps/c2.txt 0x74e0b0 7.0 11.4)"
FILTER="$FILTER,$(fc caps/c3.txt 0xf2c078 11.4 16.0)"
FILTER="$FILTER,drawbox=x=0:y=704:w=1280:h=96:color=0x08090c@0.72:t=fill:enable='between(t,17.6,29.4)'"
FILTER="$FILTER,$(fc caps/c4.txt 0x74e0b0 17.6 29.4)"
FILTER="$FILTER,drawbox=x=0:y=704:w=1280:h=96:color=0x08090c@0.72:t=fill:enable='between(t,29.6,34.6)'"
FILTER="$FILTER,$(fc caps/c5.txt 0xe9eef5 29.6 34.6)"
FILTER="$FILTER,fade=t=in:st=0:d=0.6,fade=t=out:st=40.5:d=1.2[v]"
ffmpeg -y -hide_banner -loglevel error -loop 1 -t 2.6 -i cover-1200x630.png -framerate 4.2 -i frames/frame-%05d.jpg -filter_complex "$FILTER" -map "[v]" -c:v libx264 -pix_fmt yuv420p -crf 21 -movflags +faststart ledgerline-demo-silent.mp4
ffprobe -v error -show_entries format=duration -of default=nw=1:nk=1 ledgerline-demo-silent.mp4
