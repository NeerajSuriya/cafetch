#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

# Expo Go remains the default workflow. Use `android` for Expo Go over USB,
# or `dev-client` for the installed native development build.
target="${1:-web}"
if (( $# > 0 )); then
  shift
fi

ANDROID_PACKAGE="com.neerajsuriya.cafetch"
metro_port="${CAFETCH_METRO_PORT:-}"
configured_api="${CAFETCH_API_BASE_URL:-${EXPO_PUBLIC_API_BASE_URL:-}}"
backend_pid=""

cleanup() {
  if [[ -n "$backend_pid" ]] && kill -0 "$backend_pid" 2>/dev/null; then
    kill "$backend_pid" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

port_is_open() {
  local port="$1"
  (exec 3<>"/dev/tcp/127.0.0.1/$port") >/dev/null 2>&1
}

choose_metro_port() {
  local candidate
  if [[ -n "$metro_port" ]]; then
    [[ "$metro_port" =~ ^[0-9]+$ ]] && (( metro_port >= 1 && metro_port <= 65535 )) || {
      printf 'CAFETCH_METRO_PORT must be between 1 and 65535.\n' >&2
      exit 2
    }
    if port_is_open "$metro_port"; then
      printf 'Metro port %s is already in use. Choose another with CAFETCH_METRO_PORT.\n' "$metro_port" >&2
      ss -ltnp 2>/dev/null | grep -E ":${metro_port}\\b" >&2 || true
      exit 1
    fi
    return
  fi

  # 8081 is Expo's default; 8083 was used by the previous workflow. Keep 8085
  # as a deterministic fallback instead of colliding with an existing server.
  for candidate in 8081 8083 8085; do
    if ! port_is_open "$candidate"; then
      metro_port="$candidate"
      return
    fi
  done

  printf 'Metro ports 8081, 8083, and 8085 are in use. Stop the stale Expo server or set CAFETCH_METRO_PORT to a free port.\n' >&2
  ss -ltnp 2>/dev/null | grep -E ':(8081|8083|8085)\\b' >&2 || true
  exit 1
}

wait_for_backend() {
  local attempt
  for attempt in {1..30}; do
    if curl -fsS --max-time 1 http://127.0.0.1:8080/health >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
  done
  return 1
}

ensure_local_backend() {
  if curl -fsS --max-time 1 http://127.0.0.1:8080/health >/dev/null 2>&1; then
    echo 'Using the existing local backend on port 8080.'
    return
  fi

  if port_is_open 8080; then
    printf 'Port 8080 is occupied but does not serve the Cafetch backend.\n' >&2
    ss -ltnp 2>/dev/null | grep -E ':8080\\b' >&2 || true
    exit 1
  fi

  echo 'Starting the local backend on port 8080.'
  npm --prefix backend run dev &
  backend_pid=$!
  if ! wait_for_backend; then
    printf 'The local backend did not become ready on port 8080.\n' >&2
    exit 1
  fi
}

find_windows_lan_ip() {
  if ! command -v powershell.exe >/dev/null 2>&1; then
    return 0
  fi

  powershell.exe -NoProfile -Command '
    $addresses = Get-NetIPAddress -AddressFamily IPv4 |
      Where-Object {
        $_.IPAddress -notlike "127.*" -and
        $_.IPAddress -notlike "169.254.*" -and
        $_.InterfaceAlias -match "Wi-?Fi|Wireless|WLAN"
      } |
      Select-Object -ExpandProperty IPAddress
    if (-not $addresses) {
      $addresses = Get-NetIPAddress -AddressFamily IPv4 |
        Where-Object {
          $_.IPAddress -match "^(10|192\.168)\." -and
          $_.IPAddress -notlike "169.254.*"
        } |
        Select-Object -ExpandProperty IPAddress
    }
    $addresses | Select-Object -First 1
  ' 2>/dev/null | tr -d '\r' | awk 'NF { print; exit }'
}

find_wsl_ip() {
  ip route get 8.8.8.8 2>/dev/null |
    awk '{ for (i = 1; i <= NF; i++) if ($i == "src") { print $(i + 1); exit } }'
}

ADB_MODE=""
if command -v adb >/dev/null 2>&1; then
  ADB_MODE="native"
elif command -v adb.exe >/dev/null 2>&1; then
  ADB_MODE="windows"
elif command -v powershell.exe >/dev/null 2>&1 &&
  powershell.exe -NoProfile -Command "if (Get-Command adb.exe -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }" >/dev/null 2>&1; then
  # WSL commonly sees Windows PowerShell but not Windows platform-tools on PATH.
  ADB_MODE="powershell"
fi

run_adb() {
  case "$ADB_MODE" in
    native) command adb "$@" ;;
    windows) command adb.exe "$@" ;;
    powershell) powershell.exe -NoProfile -Command "adb.exe $*" ;;
    *) return 1 ;;
  esac
}

require_usb_device() {
  if [[ -z "$ADB_MODE" ]]; then
    printf 'ADB was not found. Install Android platform-tools and ensure adb is on PATH. Use [lan] for a Wi-Fi workflow.\n' >&2
    exit 1
  fi

  if [[ "$(run_adb -d get-state 2>/dev/null || true)" != "device" ]]; then
    printf 'No authorized USB Android device is available. Check USB debugging, then run adb devices.\n' >&2
    run_adb devices >&2 || true
    exit 1
  fi

  if ! run_adb -d shell pm path "$ANDROID_PACKAGE" >/dev/null 2>&1; then
    printf 'The Cafetch development client (%s) is not installed on the USB device.\n' "$ANDROID_PACKAGE" >&2
    exit 1
  fi
}

expo_host_mode="localhost"
use_usb=false
use_lan_api=false
use_local_backend=false
launch_args=(--go)

case "$target" in
  android)
    use_usb=true
    ;;
  dev-client)
    use_usb=true
    launch_args=(--dev-client)
    ;;
  lan)
    expo_host_mode="lan"
    use_lan_api=true
    filtered_args=()
    for arg in "$@"; do
      if [[ "$arg" == "--dev-client" ]]; then
        launch_args=(--dev-client)
      else
        filtered_args+=("$arg")
      fi
    done
    set -- "${filtered_args[@]}"
    ;;
  tunnel)
    use_lan_api=true
    # Tunnel mode must launch the installed Android development client, not web.
    launch_args=(--dev-client --tunnel --android)
    filtered_args=()
    for arg in "$@"; do
      case "$arg" in
        --dev-client|--go|--web|--android|-d|-g|-w|-a) ;;
        *) filtered_args+=("$arg") ;;
      esac
    done
    set -- "${filtered_args[@]}"
    ;;
  web|ios)
    ;;
  *)
    printf 'Usage: %s [android|dev-client|lan|tunnel|web|ios] [expo arguments...]\n' "$0" >&2
    exit 2
    ;;
esac

choose_metro_port

if [[ "$use_lan_api" == true ]]; then
  api_host="${CAFETCH_API_HOST:-$(find_windows_lan_ip)}"
  api_host="${api_host:-$(find_wsl_ip)}"
  api_host="${api_host:-$(hostname -I 2>/dev/null | tr ' ' '\n' | awk '/^[0-9]+(\.[0-9]+){3}$/ && $1 != "127.0.0.1" { print; exit }')}"
  if [[ -z "$api_host" ]]; then
    printf 'Could not detect a reachable Metro/API address. Set CAFETCH_API_HOST to the Windows Wi-Fi address.\n' >&2
    exit 1
  fi
fi

if [[ -z "$configured_api" ]]; then
  use_local_backend=true
  if [[ "$use_lan_api" == true ]]; then
    configured_api="http://${api_host}:8080"
  else
    configured_api='http://127.0.0.1:8080'
  fi
fi

if [[ "$use_local_backend" == true ]]; then
  ensure_local_backend
fi

if [[ "$use_usb" == true ]]; then
  require_usb_device
  if [[ "$configured_api" == http://127.0.0.1:8080 || "$configured_api" == http://localhost:8080 ]]; then
    run_adb -d reverse tcp:8080 tcp:8080 >/dev/null
    echo 'ADB reverse: device 8080 -> host 8080.'
  fi
  run_adb -d reverse tcp:"$metro_port" tcp:"$metro_port" >/dev/null
  echo "ADB reverse: device $metro_port -> Metro $metro_port."
  launch_args+=(--android)
fi

export EXPO_PUBLIC_API_BASE_URL="$configured_api"
if [[ "$expo_host_mode" == "lan" ]]; then
  export REACT_NATIVE_PACKAGER_HOSTNAME="${api_host:?}"
fi

printf 'Expo API: %s\n' "$EXPO_PUBLIC_API_BASE_URL"
printf 'Metro: %s:%s (%s)\n' "${REACT_NATIVE_PACKAGER_HOSTNAME:-localhost}" "$metro_port" "$target"
if [[ "$target" == "tunnel" ]]; then
  npx expo start --port "$metro_port" "${launch_args[@]}" "$@"
else
  npx expo start --host "$expo_host_mode" --port "$metro_port" "${launch_args[@]}" "$@"
fi
