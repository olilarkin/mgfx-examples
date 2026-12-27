#!/bin/sh
set -eu
# The live decoder runs on real time, while a GPU export runs at variable speed.
# Match the 25 fps footage to the 60 fps stage by timestamp after capture.
stage=${1:?Supply the 1440x900 silent stage first}
output=${2:?Supply a new .mp4 output path second}
assets=$(dirname "$0")
ffmpeg -n -hide_banner -loglevel error -i "$stage" -i "$assets/picture.mp4" -i "$assets/PolyMrithm.wav" \
  -filter_complex '
    [0:v]scale=in_color_matrix=bt601:out_color_matrix=bt709[stage];
    [1:v]scale=800:450:flags=lanczos,setsar=1,fps=60:round=up,
         fade=t=out:st=196.32:d=1.1:color=0x0b0812[film];
    [stage][film]overlay=x=320:y=32[v]' \
  -map '[v]' -map 2:a:0 -t 197.5 -c:v libx264 -preset veryfast -crf 17 \
  -colorspace bt709 -color_primaries bt709 -color_trc bt709 -pix_fmt yuv420p \
  -c:a aac -b:a 256k -movflags +faststart "$output"
