#!/bin/sh
# Run from the repository root after both Blender renders.
set -eu
cd output/gantry/blender
font="/System/Library/Fonts/Supplemental/Georgia.ttf"
sans="/System/Library/Fonts/Supplemental/Arial.ttf"
for view in plan cutaway interior; do
  ffmpeg -y -loglevel error -i "seki-$view.png" -i "averu-$view.png" \
    -filter_complex "[0:v]pad=iw+8:ih+112:0:112:color=0xf6f3ed,drawtext=fontfile=$font:text='Seki Kensetsu':fontsize=53:fontcolor=0x183837:x=(w-tw)/2:y=29[s];[1:v]pad=iw+8:ih+112:8:112:color=0xf6f3ed,drawtext=fontfile=$font:text='Averu Sasaki 1':fontsize=53:fontcolor=0x183837:x=(w-tw)/2:y=29[a];[s][a]hstack=inputs=2" \
    -frames:v 1 "Both-$view.png"
done
if [ "${1:-}" = "--stills" ]; then exit 0; fi

# Each visit comprises 48 frames. The exchange uses every fourth source frame.
test "$(find frames -name '[0-9][0-9][0-9][0-9].jpg' -size +0c | wc -l)" -eq 238
for shop in seki averu; do
  test "$(find frames -name "$shop-???.jpg" -size +0c | wc -l)" -eq 48
done
ffmpeg -y -loglevel error -framerate 24 -i frames/seki-%03d.jpg -framerate 24 -i frames/averu-%03d.jpg -framerate 24 -i frames/%04d.jpg \
  -filter_complex "[0:v][1:v][2:v]concat=n=3:v=1:a=0,pad=iw:ih+66:0:0:color=0x112932,drawtext=fontfile=$font:text='Kiji':fontsize=31:fontcolor=0xf3d7a5:x=34:y=737,drawtext=fontfile=$sans:text='SEKI KENSETSU     /     SHIN-OKACHIMACHI':fontsize=17:fontcolor=white:x=117:y=746:enable='lt(n,48)+between(n,187,269)',drawtext=fontfile=$sans:text='AVERU SASAKI 1     /     ASAKUSA':fontsize=17:fontcolor=white:x=117:y=746:enable='between(n,48,186)+gte(n,270)',drawtext=fontfile=$sans:text='CUSTOMER VIEW':fontsize=16:fontcolor=0xe1e6dc:x=w-tw-35:y=746:enable='lt(n,96)',drawtext=fontfile=$sans:text='OVEN EXCHANGE     /     4× SPEED':fontsize=16:fontcolor=0xe1e6dc:x=w-tw-35:y=746:enable='gte(n,96)'" \
  -c:v libx264 -crf 15 -pix_fmt yuv420p -movflags +faststart Kiji-film.mp4
