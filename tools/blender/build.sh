#!/bin/sh
# Rebuilds js/meshes.js: tools/blender/build.sh <human_base_meshes_bundle.blend> [work dir]
# The bundle (CC0) is on https://www.blender.org/download/demo-files/ under Asset Bundles.
set -e
D=$(cd "$(dirname "$0")" && pwd); W=${2:-$(mktemp -d)}
blender -b --factory-startup --disable-autoexec -P "$D/people.py" -- "$1" "$W"
blender -b --factory-startup -P "$D/buildings.py" -- "$W"
blender -b --factory-startup -P "$D/pack.py" -- "$W" "$D/../../js/meshes.js"
