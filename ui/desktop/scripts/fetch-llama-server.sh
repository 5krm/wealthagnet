#!/usr/bin/env bash
# Downloads the official llama.cpp server builds that WealthAgent bundles as its Local AI engine.
#
#   scripts/fetch-llama-server.sh linux|windows [tag]
#
# Result (picked up by forge extraResource → resources/llama):
#   src/llama/VERSION
#   src/llama/gpu/llama-server[.exe] + shared libs   (Vulkan: NVIDIA / AMD / Intel GPUs)
#   src/llama/cpu/llama-server[.exe] + shared libs   (fallback when no usable GPU)
set -euo pipefail

PLATFORM="${1:?usage: fetch-llama-server.sh linux|windows [tag]}"
TAG="${2:-${LLAMA_CPP_TAG:-b12995}}"
BASE="https://github.com/ggml-org/llama.cpp/releases/download/${TAG}"
HERE="$(cd "$(dirname "$0")/.." && pwd)"
DEST="${HERE}/src/llama"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

case "$PLATFORM" in
  linux)
    CPU_ASSET="llama-${TAG}-bin-ubuntu-x64.tar.gz"
    GPU_ASSET="llama-${TAG}-bin-ubuntu-vulkan-x64.tar.gz"
    EXE="llama-server"
    ;;
  windows)
    CPU_ASSET="llama-${TAG}-bin-win-cpu-x64.zip"
    GPU_ASSET="llama-${TAG}-bin-win-vulkan-x64.zip"
    EXE="llama-server.exe"
    ;;
  *)
    echo "unknown platform: $PLATFORM" >&2
    exit 2
    ;;
esac

fetch() {
  local asset="$1" variant="$2"
  local out="$WORK/$asset" ex="$WORK/x-$variant"
  echo "::group::llama.cpp $TAG $variant ($asset)"
  curl -fL --retry 5 --retry-delay 5 -o "$out" "$BASE/$asset"
  mkdir -p "$ex"
  case "$asset" in
    *.tar.gz) tar -xzf "$out" -C "$ex" ;;
    *.zip)
      if command -v unzip > /dev/null; then unzip -q "$out" -d "$ex"; else 7z x -y -o"$ex" "$out" > /dev/null; fi
      ;;
  esac
  local bin
  bin="$(find "$ex" -type f -name "$EXE" | head -n 1)"
  if [ -z "$bin" ]; then
    echo "llama-server not found in $asset" >&2
    find "$ex" -maxdepth 3 | head -50 >&2
    exit 1
  fi
  local src_dir
  src_dir="$(dirname "$bin")"
  rm -rf "${DEST:?}/$variant"
  mkdir -p "$DEST/$variant"
  cp -a "$bin" "$DEST/$variant/"
  # shared libraries next to the server (ggml backends, llama, mtmd, runtime DLLs)
  find "$src_dir" -maxdepth 1 \( -name '*.dll' -o -name '*.so' -o -name '*.so.*' -o -name '*.dylib' \) \
    -exec cp -L {} "$DEST/$variant/" \;  # dereference: packagers may not keep symlinks
  # license of the bundled engine
  for lic in LICENSE LICENSE.txt licenses; do
    if [ -e "$src_dir/$lic" ]; then cp -a "$src_dir/$lic" "$DEST/$variant/"; fi
  done
  chmod +x "$DEST/$variant/$EXE"
  ls -la "$DEST/$variant"
  echo "::endgroup::"
}

mkdir -p "$DEST"
fetch "$CPU_ASSET" cpu
fetch "$GPU_ASSET" gpu
echo "$TAG" > "$DEST/VERSION"
du -sh "$DEST"/*
