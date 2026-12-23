set -eu
node_modules/.bin/esbuild scripts/rich.js --bundle --format=esm --minify --outfile=build/rich.js
