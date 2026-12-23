#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")"
if ! command -v python3 >/dev/null 2>&1; then
  printf '%s\n' '需要 Python 3.10 或更新版本；安装后再启动。'
  exit 1
fi
exec python3 server.py "$@"
