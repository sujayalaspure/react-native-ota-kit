#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
CLI="$ROOT/tools/ota-cli/bin/ota.js"
CONFIG="$ROOT/ota.config.json"

# ── Colours ───────────────────────────────────────────────────────────────────
BOLD='\033[1m'
CYAN='\033[0;36m'
GREEN='\033[0;32m'
YELLOW='\033[0;33m'
RED='\033[0;31m'
NC='\033[0m'

echo ""
echo -e "${BOLD}${CYAN}╔══════════════════════════════════════╗${NC}"
echo -e "${BOLD}${CYAN}║        OTA Bundle & Publish          ║${NC}"
echo -e "${BOLD}${CYAN}╚══════════════════════════════════════╝${NC}"
echo ""

# ── Read defaults from ota.config.json ───────────────────────────────────────
DEFAULT_SERVER=$(node -e "try{const c=require('$CONFIG');console.log(c.serverUrl||'')}catch(e){console.log('')}" 2>/dev/null)
DEFAULT_CHANNEL=$(node -e "try{const c=require('$CONFIG');console.log(c.channel||'production')}catch(e){console.log('production')}" 2>/dev/null)
DEFAULT_APP_VER=$(node -e "try{const c=require('$CONFIG');console.log(c.appVersion||'>=1.0.0')}catch(e){console.log('>=1.0.0')}" 2>/dev/null)

# ── Prompt helpers ────────────────────────────────────────────────────────────
prompt() {
  local var_name="$1"
  local display="$2"
  local default="$3"
  local input

  if [[ -n "$default" ]]; then
    echo -ne "${BOLD}$display${NC} ${YELLOW}[$default]${NC}: "
  else
    echo -ne "${BOLD}$display${NC}: "
  fi

  read -r input
  if [[ -z "$input" && -n "$default" ]]; then
    input="$default"
  fi

  # Validate non-empty
  while [[ -z "$input" ]]; do
    echo -e "${RED}This field is required.${NC}"
    echo -ne "${BOLD}$display${NC}: "
    read -r input
  done

  printf -v "$var_name" '%s' "$input"
}

prompt_select() {
  local var_name="$1"
  local display="$2"
  local default="$3"
  shift 3
  local options=("$@")

  echo -e "${BOLD}$display${NC}"
  for i in "${!options[@]}"; do
    if [[ "${options[$i]}" == "$default" ]]; then
      echo -e "  ${GREEN}$(($i+1)). ${options[$i]} (default)${NC}"
    else
      echo "  $(($i+1)). ${options[$i]}"
    fi
  done
  echo -ne "Choice [1-${#options[@]}]: "
  read -r choice

  if [[ -z "$choice" ]]; then
    printf -v "$var_name" '%s' "$default"
  else
    local idx=$(( choice - 1 ))
    if [[ $idx -ge 0 && $idx -lt ${#options[@]} ]]; then
      printf -v "$var_name" '%s' "${options[$idx]}"
    else
      printf -v "$var_name" '%s' "$default"
    fi
  fi
}

# ── Collect inputs ────────────────────────────────────────────────────────────
prompt LABEL       "Version label (e.g. v1.0.11)"   ""

# Validate semver format: v<major>.<minor>.<patch>[-prerelease]
while ! [[ "$LABEL" =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-[a-zA-Z0-9._-]+)?$ ]]; do
  echo -e "${RED}Invalid label '$LABEL'. Must follow semver: v1.2.3 or v1.2.3-patch1${NC}"
  prompt LABEL "Version label (e.g. v1.0.11)" ""
done
prompt_select PLATFORM "Platform"                   "android" "android" "ios" "both"

# Use config values directly — no prompt needed
SERVER="$DEFAULT_SERVER"
CHANNEL="$DEFAULT_CHANNEL"
APP_VERSION="$DEFAULT_APP_VER"

# Optional: mandatory flag
echo -ne "${BOLD}Mandatory update?${NC} ${YELLOW}[y/N]${NC}: "
read -r mandatory_input
MANDATORY="false"
[[ "$mandatory_input" =~ ^[Yy]$ ]] && MANDATORY="true"

# ── Credentials (never stored in the repo) ───────────────────────────────────
if [[ -z "${OTA_SECRET:-}" ]]; then
  echo -e "${RED}OTA_SECRET is not set. Export it first:  export OTA_SECRET=...${NC}"
  exit 1
fi
SIGNING_KEY="${OTA_SIGNING_KEY_PATH:-$HOME/.ota/signing-key.pem}"
if [[ ! -f "$SIGNING_KEY" ]]; then
  echo -e "${RED}Signing key not found at $SIGNING_KEY. Run: node $CLI keygen${NC}"
  exit 1
fi

# ── Summary ───────────────────────────────────────────────────────────────────
echo ""
echo -e "${BOLD}${CYAN}── Summary ─────────────────────────────────${NC}"
echo -e "  Label      : ${GREEN}$LABEL${NC}"
echo -e "  Platform   : ${GREEN}$PLATFORM${NC}"
echo -e "  Channel    : ${GREEN}$CHANNEL${NC}"
echo -e "  App version: ${GREEN}$APP_VERSION${NC}"
echo -e "  Mandatory  : ${GREEN}$MANDATORY${NC}"
echo -e "  Server     : ${GREEN}$SERVER${NC}"
echo -e "  (Server/Channel loaded from ota.config.json; secret from \$OTA_SECRET)"
echo -e "${BOLD}${CYAN}────────────────────────────────────────────${NC}"
echo ""
echo -ne "${BOLD}Proceed? [Y/n]:${NC} "
read -r confirm
[[ "$confirm" =~ ^[Nn]$ ]] && echo "Aborted." && exit 0

# ── Step 1: Build CLI (always, so dist never lags behind src) ────────────────
echo ""
echo -e "${YELLOW}Building OTA CLI...${NC}"
if [[ ! -d "$ROOT/tools/ota-cli/node_modules" ]]; then
  (cd "$ROOT/tools/ota-cli" && npm install)
fi
(cd "$ROOT/tools/ota-cli" && npm run build)

# ── Step 2: Bundle ────────────────────────────────────────────────────────────
echo ""
echo -e "${BOLD}${CYAN}[1/2] Bundling...${NC}"
OTA_CLI_COMPILED=1 node "$CLI" bundle \
  --label "$LABEL" \
  --platform "$PLATFORM"

# ── Step 3: Publish ───────────────────────────────────────────────────────────
echo ""
echo -e "${BOLD}${CYAN}[2/2] Publishing...${NC}"
MANDATORY_FLAG=""
[[ "$MANDATORY" == "true" ]] && MANDATORY_FLAG="--mandatory"

OTA_CLI_COMPILED=1 node "$CLI" publish \
  --label "$LABEL" \
  --platform "$PLATFORM" \
  $MANDATORY_FLAG

echo ""
echo -e "${GREEN}${BOLD}✅ Done! Release '$LABEL' published to $SERVER${NC}"
echo ""
