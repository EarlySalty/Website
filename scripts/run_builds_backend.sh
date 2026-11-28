#!/usr/bin/env bash
# Startet das Rust-Website-Backend ("Deadlock Meta"-API inkl. Coaching-Plattform)
# auf 127.0.0.1. Secrets kommen wie beim Bot aus Infisical (dl-infisical-env),
# damit u.a. TWITCH_INTERNAL_API_TOKEN (Coaching-Mirror) und Discord-OAuth verfuegbar sind.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"   # .../Website
RUST_BACKEND_BIN="${RUST_BACKEND_BIN:-/opt/deadlock/website-backend/current/ddc-website-backend}"
INFISICAL_CONFIG_FILE="${INFISICAL_CONFIG_FILE:-$HOME/.config/deadlock-bots/infisical.conf}"
DEPLOY_PREFLIGHT="${DEPLOY_PREFLIGHT:-$HOME/Documents/Admin-Scripts/deploy-preflight.sh}"

# Die Freigabe gehört zum Deploy, nicht zum Wiederanlauf eines vorhandenen
# Binaries. Medienvorschauen oder andere Arbeit im Checkout dürfen den bereits
# ausgelieferten Dienst nach einem Neustart nicht stilllegen.
if [[ "${1:-}" == "--check-deploy" && "$#" == "1" ]]; then
  if [[ "${DEPLOY_PREFLIGHT_ALLOW_DIRTY:-0}" == "1" ]]; then
    echo "FEHLER: Deploy-Freigabe darf nicht mit ALLOW_DIRTY umgangen werden." >&2
    exit 1
  fi
  if [[ ! -x "$DEPLOY_PREFLIGHT" ]]; then
    echo "FEHLER: deploy-preflight fehlt: $DEPLOY_PREFLIGHT" >&2
    exit 1
  fi
  exec "$DEPLOY_PREFLIGHT" "$ROOT_DIR" main "website-backend" --deploy
fi
if [[ "$#" != "0" ]]; then
  echo "Aufruf: $0 [--check-deploy]" >&2
  exit 1
fi

if [[ ! -f "$INFISICAL_CONFIG_FILE" ]]; then
  echo "Missing Infisical config: $INFISICAL_CONFIG_FILE" >&2
  exit 1
fi

set -a
source "$INFISICAL_CONFIG_FILE"
set +a

if [[ -n "${CREDENTIALS_DIRECTORY:-}" && -f "$CREDENTIALS_DIRECTORY/infisical-token" ]]; then
  INFISICAL_SERVICE_TOKEN="$(<"$CREDENTIALS_DIRECTORY/infisical-token")"
  export INFISICAL_SERVICE_TOKEN
fi

if [[ -z "${INFISICAL_SERVICE_TOKEN:-}" ]]; then
  echo "INFISICAL_SERVICE_TOKEN nicht gesetzt — weder in $INFISICAL_CONFIG_FILE noch via systemd-creds." >&2
  exit 1
fi

INFISICAL_LOADER="${INFISICAL_LOADER:-/home/naniadm/.local/bin/dl-infisical-env}"
if [[ "${DL_INFISICAL_READY:-0}" != "1" ]]; then
  if [[ ! -x "$INFISICAL_LOADER" ]]; then
    echo "Infisical loader nicht gefunden oder nicht ausführbar: $INFISICAL_LOADER" >&2
    exit 1
  fi
  export DL_INFISICAL_READY=1
  exec "$INFISICAL_LOADER" --profile all -- "$0" "$@"
fi
unset DL_INFISICAL_READY
unset INFISICAL_SERVICE_TOKEN

# Eigene oeffentliche OAuth-Rueck-Adresse (redirect_after im delegierten Flow):
# Der zentrale Broker (/callback/discord, 127.0.0.1:8766) leitet nach dem
# Discord-Login hierher zurueck. Caddy strippt /coaching, bevor das Backend die
# Anfrage sieht -> ohne diese Zeile baut das Backend die URL ohne /coaching-Praefix
# und der Broker landet auf einem 404. Die bei Discord registrierte URI bleibt
# unveraendert (/callback/discord); das hier ist nur die Rueckleitung an diesen Dienst.
# Scrim-Funktionen laufen ueber den Turnierdienst statt ueber das alte Website-Backend.
# Die beiden Basis-URLs haben in config.rs passende Loopback-Defaults (8900 turnier-bot,
# 8770 dl-bot-Broker); die Tokens kommen aus Infisical. Zurueck auf den alten Weg:
# diese Zeile auf "legacy" setzen und das Backend neu starten.
export SCRIM_BACKEND_MODE=proxy

export AUTH_PUBLIC_CALLBACK_URL="https://deutsche-deadlock-community.de/coaching/api/auth/discord/callback"
# Linked-Role-Provider: die beiden Callbacks laufen ueber eigene Caddy-Routen ohne
# /coaching-Praefix, damit die im Discord-Portal eingetragene URI kurz bleibt.
# Die Routen liegen im Caddy-Repo, hosts/v50671/Caddyfile (Matcher @linked_roles,
# /linked-role/* und /auth/discord/{steam,creator}/callback -> 127.0.0.1:8772).
# Fehlt der Block dort, laeuft Discords Callback in einen 404.
# Steam laeuft bis auf Weiteres ueber die Master-Application; im Dev-Portal ist dort
# nur die Legacy-URI registriert, und Discord prueft die redirect_uri exakt gegen die
# App der client_id. Die Callback-URL muss deshalb der Application folgen, die das
# Backend tatsaechlich benutzt: liegen eigene Steam-Zugangsdaten in Infisical, ist es
# die kurze URI der eigenen App, sonst die Legacy-URI der Master-App. Eine feste Zeile
# waere in genau einem der beiden Faelle immer falsch (invalid_grant beim Token-Tausch).
if [[ -n "${DISCORD_STEAM_CLIENT_ID:-}${DISCORD_STEAM_APP_ID:-}${DISCORD_STEAM_CLIENT_SECRET:-}${DISCORD_STEAM_BOT_TOKEN:-}" ]]; then
  export DISCORD_STEAM_CALLBACK_URL="https://deutsche-deadlock-community.de/auth/discord/steam/callback"
  echo "Linked Roles: eigene Steam-Application aktiv (kurze Callback-URI)." >&2
else
  export DISCORD_STEAM_CALLBACK_URL="https://deutsche-deadlock-community.de/coaching/api/auth/discord/linked-role/callback"
  echo "Linked Roles: Steam laeuft auf der Master-Application (Legacy-Callback-URI)." >&2
fi
export DISCORD_CREATOR_CALLBACK_URL="https://deutsche-deadlock-community.de/auth/discord/creator/callback"

if [[ ! -x "$RUST_BACKEND_BIN" ]]; then
  echo "Rust Website Backend fehlt oder ist nicht ausführbar: $RUST_BACKEND_BIN" >&2
  exit 1
fi
if [[ -z "${DEADLOCK_CENTRAL_DSN:-}" ]]; then
  echo "DEADLOCK_CENTRAL_DSN fehlt nach Infisical-Export; Rust Website Backend startet nicht." >&2
  exit 1
fi
echo "Rust Website Backend: central DB DSN present: true" >&2
if [[ -z "${BRAIN_PG_READONLY_PASSWORD:-}" ]]; then
  echo "BRAIN_PG_READONLY_PASSWORD fehlt nach Infisical-Export; Rust Website Backend startet nicht." >&2
  exit 1
fi
BRAIN_DB_GROUP="${BRAIN_DB_GROUP:-deadlock-brain-db}"
BRAIN_DB_GID="$(getent group "$BRAIN_DB_GROUP" | cut -d: -f3 || true)"
if [[ -z "$BRAIN_DB_GID" ]]; then
  echo "Gruppe $BRAIN_DB_GROUP fehlt; Brain-Socket nicht erreichbar." >&2
  exit 1
fi
if ! id -G | tr ' ' '\n' | grep -qx "$BRAIN_DB_GID"; then
  echo "Dienstprozess hat die Gruppe $BRAIN_DB_GROUP nicht; SupplementaryGroups der System-Unit prüfen." >&2
  exit 1
fi
exec "$RUST_BACKEND_BIN"
