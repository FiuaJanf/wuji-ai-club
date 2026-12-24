#!/bin/sh
set -eu
rm -rf dist
mkdir -p dist
cp -R server.js package.json public dist/
cp run.sh dist/run.sh
chmod 755 dist/run.sh
