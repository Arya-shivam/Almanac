#!/bin/sh
# The checked-in site also opens directly from disk.
set -eu
cd "$(dirname "$0")/.."
out=${1:-_site}
mkdir -p "$out/fonts" "$out/screens"
cp site/index.html site/style.css site/main.js site/land.js site/mark.svg site/compass.mp4 site/compass.png site/og.png "$out/"
cp site/fonts/* "$out/fonts/"
cp site/screens/*.webp "$out/screens/"
