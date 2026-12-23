#!/bin/zsh
# gif.sh <in.mp4> <out.gif> <width> <fps>
ffmpeg -v error -y -i "$1" -vf "fps=$4,scale=$3:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle" -loop 0 "$2"
ls -la "$2"
