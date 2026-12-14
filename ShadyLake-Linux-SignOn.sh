#!/usr/bin/env bash
# Shady Lake 0.9.2 — Chromebook Linux bridge + trusted LAN tablet
# Locally prompts for VeSync credentials and wall passphrase. No credentials saved.
set -euo pipefail
cd "${HOME}/shady-lake"
if [ -z "${VIRTUAL_ENV:-}" ]; then
  for candidate in "${HOME}/shady-lake-venv/bin/activate" "${HOME}/shady-lake/.venv/bin/activate" "${HOME}/.venvs/shady-lake-venv/bin/activate"; do
    if [ -f "$candidate" ]; then
      # shellcheck disable=SC1090
      source "$candidate"
      break
    fi
  done
fi
if ! python3 -c 'import pyvesync' >/dev/null 2>&1; then
  echo 'The Shady Lake Python virtual environment is not active.'
  echo 'Activate your existing (shady-lake-venv) environment, then rerun this script.'
  exit 2
fi
printf '\nSHADY LAKE | LINUX SIGN-ON + LENOVO WALL\n'
printf 'This opens TCP 8787 on your trusted home network only.\n'
printf 'LAN HTTP traffic is not encrypted: use a trusted private Wi-Fi network.\n'
printf 'ChromeOS Linux port forwarding must be enabled for TCP 8787.\n\n'
git pull --ff-only
exec python3 local-bridges/run-local-lab.py --real-control --lan
