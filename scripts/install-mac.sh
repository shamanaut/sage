#!/bin/zsh
# Installs Sage as a background service on this Mac (HAL): starts at login, restarts if it stops.
# Run from the repo folder:   ./scripts/install-mac.sh
# To remove:                  ./scripts/install-mac.sh --uninstall
# Sage's ports come from the registry (shamanaut/hal-registry, ports.json): local 4753 (SAGE_PORT), Tailscale :8447.
set -e
LABEL=ca.sage.server
PLIST=~/Library/LaunchAgents/$LABEL.plist
DIR=${0:A:h:h}/web
PORT=${SAGE_PORT:-4753}
NODE=$(command -v node || true)

if [[ "$1" == "--uninstall" ]]; then
  launchctl bootout gui/$UID/$LABEL 2>/dev/null || true
  rm -f $PLIST
  echo "Removed. Your data stays in ~/Library/Application Support/Sage, and your notes in the vault."
  exit 0
fi
[[ -z "$NODE" ]] && { echo "Node isn't installed. Install it with:  brew install node"; exit 1; }
if command -v halport >/dev/null && ! launchctl print gui/$UID/$LABEL >/dev/null 2>&1; then
  halport free $PORT || { echo "Port $PORT is already in use. Run 'halport check' to see what holds it."; exit 1; }
fi
echo "Installing dependencies (Anthropic SDK, web-push)…"
( cd "$DIR" && npm ci --omit=dev --no-audit --no-fund ) || { echo "npm couldn't install the dependencies. Check the network and run this again."; exit 1; }

mkdir -p ~/Library/LaunchAgents ~/Library/Logs
cat > $PLIST <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>$NODE</string><string>$DIR/server.js</string></array>
  <key>WorkingDirectory</key><string>$DIR</string>
  <key>EnvironmentVariables</key><dict><key>SAGE_PORT</key><string>$PORT</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$HOME/Library/Logs/Sage.log</string>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/Sage.log</string>
</dict></plist>
PL
launchctl bootout gui/$UID/$LABEL 2>/dev/null || true
launchctl enable gui/$UID/$LABEL
launchctl bootstrap gui/$UID $PLIST
sleep 1
echo "Sage is running at http://localhost:$PORT"
echo
echo "To reach it from the iPhone, iPad and MacBook over Tailscale (HTTPS, needed for notifications):"
if command -v halport >/dev/null; then echo "  halport serve sage"; else echo "  tailscale serve --bg --https=8447 localhost:$PORT"; fi
echo "Then open https://hals-mac-mini.tail100c35.ts.net:8447 and add it to the Home Screen."
