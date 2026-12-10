#!/usr/bin/env bash
set -euo pipefail

# WSL2 has its own address. Physical devices need the Windows Wi-Fi address for
# both Expo's QR URL and the API; detect it instead of storing a changing IP.
target="${1:-web}"
shift || true
api_host="${CAFETCH_API_HOST:-}"
expo_host_mode="localhost"
launch_args=()
use_lan_api=false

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

case "$target" in
  web|ios)
    expo_host_mode="localhost"
    ;;
  tunnel)
    use_lan_api=true
    launch_args+=(--tunnel)
    ;;
  android)
    if command -v adb >/dev/null 2>&1 && adb get-state >/dev/null 2>&1; then
      adb reverse tcp:8080 tcp:8080 >/dev/null
      adb reverse tcp:8081 tcp:8081 >/dev/null
      api_host="127.0.0.1"
      expo_host_mode="localhost"
      launch_args+=(--android)
      echo "Using adb reverse for API and Metro ports 8080 and 8081."
    else
      target="lan"
      expo_host_mode="lan"
      use_lan_api=true
    fi
    ;;
  lan)
    expo_host_mode="lan"
    use_lan_api=true
    ;;
  *)
    printf 'Usage: %s [web|ios|android|lan|tunnel] [expo arguments...]\n' "$0" >&2
    exit 2
    ;;
esac

if [[ "$use_lan_api" == true && -z "$api_host" ]]; then
  api_host="$(find_windows_lan_ip)"
fi

if [[ "$use_lan_api" == true && -z "$api_host" ]]; then
  api_host="$(find_wsl_ip)"
fi

if [[ "$use_lan_api" == true && -z "$api_host" ]]; then
  api_host="$(hostname -I 2>/dev/null | tr ' ' '\n' | awk '/^[0-9]+(\.[0-9]+){3}$/ && $1 != "127.0.0.1" { print; exit }')"
fi

if [[ "$use_lan_api" == true && -z "$api_host" ]]; then
  printf 'Could not detect a reachable API address. Set CAFETCH_API_HOST to the Windows Wi-Fi address.\n' >&2
  exit 1
fi

if [[ -n "$api_host" ]]; then
  export EXPO_PUBLIC_API_BASE_URL="http://${api_host}:8080"
elif [[ -z "${EXPO_PUBLIC_API_BASE_URL:-}" ]]; then
  export EXPO_PUBLIC_API_BASE_URL="http://localhost:8080"
fi
if [[ "$expo_host_mode" == "lan" ]]; then
  export REACT_NATIVE_PACKAGER_HOSTNAME="$api_host"
fi

printf 'Expo API: %s\n' "$EXPO_PUBLIC_API_BASE_URL"
printf 'Expo host mode: %s%s\n' "$expo_host_mode" "${REACT_NATIVE_PACKAGER_HOSTNAME:+ (${REACT_NATIVE_PACKAGER_HOSTNAME})}"
if [[ "$target" == "tunnel" ]]; then
  exec npx expo start "${launch_args[@]}" "$@"
fi
exec npx expo start --host "$expo_host_mode" "${launch_args[@]}" "$@"
