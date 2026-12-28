#!/bin/sh
# Builds the single-page site: index.html is the page shell followed by the scripts, in order.
set -e
cd "$(dirname "$0")"
cat src/head.html src/prelude.js src/examples.js src/core.js src/view.js > index.html
echo "built index.html ($(wc -c < index.html) bytes)"
