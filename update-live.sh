#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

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

docker compose pull api
docker compose up -d --remove-orphans

sleep 2
if ! docker compose ps --status running --services | grep -qx api; then
  echo "ERROR: api container is not running"
  docker compose ps -a
  docker compose logs --tail=100 api
  exit 1
fi

echo "tag=${IMAGE_TAG}"
docker compose ps
