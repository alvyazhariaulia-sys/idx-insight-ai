#!/bin/sh
cd "$(dirname "$0")"
echo "Menjalankan IDX Insight AI di http://localhost:8080"
if command -v python3 >/dev/null 2>&1; then python3 -m http.server 8080
elif command -v python >/dev/null 2>&1; then python -m http.server 8080
else npx --yes serve -l 8080 .; fi
