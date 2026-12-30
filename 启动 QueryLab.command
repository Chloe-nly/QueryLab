#!/bin/zsh
cd "${0:A:h}" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null; then
  versions=("$HOME"/.nvm/versions/node/*/bin/node(Nom))
  if (( ${#versions} )); then export PATH="${versions[1]:h}:$PATH"; fi
fi
if ! command -v node >/dev/null; then
  echo '请先安装 Node.js 22 或更高版本。'
  exit 1
fi
if [[ ! -d node_modules/@electric-sql/pglite ]]; then
  npm ci --ignore-scripts --no-audit --no-fund || exit 1
fi
url="http://127.0.0.1:${PORT:-4175}"
if curl --silent --fail "$url/api/status" | grep -q '"campaigns"'; then
  open "$url"
  exit 0
fi
( for n in {1..60}; do
  if curl --silent --fail "$url/api/status" | grep -q '"campaigns"'; then
    open "$url"
    break
  fi
  sleep 0.4
done ) &
echo '窗口保持开启即可使用。按 Control + C 停止本地服务。'
exec node server.js
