#!/bin/bash
# Push the entry with the GitHub token read inside the script, never on a command line.
set -e
TOK=$(tr -d '\n' < /root/.agent/makefun/ghtok)
cd /root/.agent/makefun/radar2
git remote set-url origin "https://x-access-token:${TOK}@github.com/hypno982/token-radar.git"
git push origin main 2>&1 | tail -2
git remote set-url origin https://github.com/hypno982/token-radar.git
git rev-parse HEAD
