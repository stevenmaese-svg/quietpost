#!/bin/bash
set -eu
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null || ! node -e 'process.exit(Number(process.versions.node.split(".")[0])<24?1:0)'; then
  echo "Install Node.js 24 or newer from https://nodejs.org and run this installer again."
  exit 1
fi
npm ci --no-audit --no-fund
npm run self-host
