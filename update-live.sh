#!/usr/bin/env bash
# Build/push wwebjs-api worker image, then refresh workers via the wweb-admin orchestrator.
# Pins WORKER_IMAGE_TAG in the sibling stack; orchestrator recreates managed containers.
# Live runtime does not start the standalone compose `api` service.
set -euo pipefail
cd "$(dirname "$0")"

WWEB_ADMIN_PATH="${WWEB_ADMIN_PATH:-/var/www/web/wweb-admin}"

upsert_env() {
  local key="$1"
  local value="$2"
  local file="$3"
  touch "$file"
  if grep -qE "^${key}=" "$file" 2>/dev/null; then
    grep -vE "^${key}=" "$file" >"${file}.tmp" || true
    mv "${file}.tmp" "$file"
  fi
  printf '%s=%s\n' "$key" "$value" >>"$file"
}

git reset --hard
git pull origin main

if [[ -f .env ]]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi
IMAGE_TAG="$(git rev-parse --short HEAD)"
export IMAGE_TAG
echo "IMAGE_TAG=${IMAGE_TAG} REGISTRY_BUILD=${REGISTRY_BUILD:-0}"

if [[ "${REGISTRY_BUILD:-0}" == "1" ]]; then
  docker compose build
  docker compose push api
  echo "Pushed ${REGISTRY:-192.168.1.20:4321}/${IMAGE_NAME:-wwebjs-api}:${IMAGE_TAG}"
  exit 0
fi

if [[ ! -d "$WWEB_ADMIN_PATH" ]]; then
  echo "ERROR: wweb-admin path missing: ${WWEB_ADMIN_PATH}"
  echo "Deploy/clone wweb-admin first; workers run only via that stack."
  exit 1
fi
if [[ ! -x "$WWEB_ADMIN_PATH/update-live.sh" ]]; then
  echo "ERROR: ${WWEB_ADMIN_PATH}/update-live.sh missing or not executable"
  exit 1
fi

# Pin worker tag in wweb-admin .env without touching ADMIN_IMAGE_TAG.
upsert_env WORKER_IMAGE_TAG "$IMAGE_TAG" "${WWEB_ADMIN_PATH}/.env"
echo "Set WORKER_IMAGE_TAG=${IMAGE_TAG} in ${WWEB_ADMIN_PATH}/.env"

# Pull image, recreate wweb-admin with new tag, rm managed workers; orchestrator recreates.
(
  cd "$WWEB_ADMIN_PATH"
  DEPLOY_MODE=workers WORKER_IMAGE_TAG="$IMAGE_TAG" ./update-live.sh workers
)

echo "worker tag=${IMAGE_TAG} pinned; orchestrator owns worker containers"
