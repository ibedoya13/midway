#!/usr/bin/env bash
# Deploy Midway end to end: backend (Cloud Run) first, then the frontend
# (Cloudflare Worker), with a verification of both at the end.
#
# Order matters: the frontend bundle embeds the backend's WebSocket URL at
# build time, so the backend goes first and its public URL is read back
# from Cloud Run before building. Redeploying the backend restarts the
# instance: in-progress rooms are lost.
set -euo pipefail

cd "$(dirname "$0")/.."

PROJECT="${PROJECT:-amarrete}"
REGION="${REGION:-us-central1}"
SERVICE="${SERVICE:-midway}"
IMAGE_REPO="${IMAGE_REPO:-midway}"
IMAGE_TAG="${IMAGE_TAG:-v$(date +%Y%m%d%H%M%S)}"
IMAGE="${REGION}-docker.pkg.dev/${PROJECT}/${IMAGE_REPO}/midway:${IMAGE_TAG}"
SERVER_DIR="apps/server"
WEB_DIR="apps/midway"
FRONTEND_URL="https://midway.amarrete.com"

# gcloud may live outside PATH on this machine.
if ! command -v gcloud >/dev/null 2>&1; then
  export PATH="$HOME/google-cloud-sdk/bin:$PATH"
fi
for tool in gcloud cf npm curl; do
  command -v "$tool" >/dev/null 2>&1 || {
    echo "ERROR: no se encontró '$tool' en PATH." >&2
    exit 1
  }
done

ACCOUNT="$(gcloud config get-value account 2>/dev/null || true)"
if [ -z "$ACCOUNT" ]; then
  echo "ERROR: gcloud no tiene cuenta activa. Ejecuta: gcloud auth login" >&2
  exit 1
fi
echo "==> Desplegando Midway en $PROJECT ($REGION) como $ACCOUNT"
echo "    OJO: redesplegar el backend reinicia la instancia y se pierden las salas en curso."

echo "==> APIs necesarias"
gcloud services enable run.googleapis.com artifactregistry.googleapis.com \
  cloudbuild.googleapis.com storage.googleapis.com --project="$PROJECT"

echo "==> Repositorio de imágenes $IMAGE_REPO"
gcloud artifacts repositories describe "$IMAGE_REPO" \
  --location="$REGION" --project="$PROJECT" >/dev/null 2>&1 \
  || gcloud artifacts repositories create "$IMAGE_REPO" \
       --repository-format=docker --location="$REGION" --project="$PROJECT"

# `gcloud run deploy --source` uploads a zip to the run-sources bucket and
# Cloud Build reads it as the build service account. Without an explicit
# binding there the build dies with:
#   "does not have storage.objects.get access to ... run-sources-<project>-<region>/...zip"
# Grant it on that bucket only (idempotent), to both the compute default SA
# (what this project's builds run as) and the Cloud Build SA.
echo "==> Permisos del bucket de fuentes run-sources-${PROJECT}-${REGION}"
PROJECT_NUMBER="$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')"
SOURCE_BUCKET="gs://run-sources-${PROJECT}-${REGION}"
# Both service accounts the build may run as (see the bucket note above).
BUILD_SAS="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com ${PROJECT_NUMBER}@cloudbuild.gserviceaccount.com"
for SA in $BUILD_SAS; do
  gcloud storage buckets add-iam-policy-binding "$SOURCE_BUCKET" \
    --member="serviceAccount:${SA}" --role=roles/storage.objectAdmin >/dev/null
  echo "    $SA: roles/storage.objectAdmin"
done

# The build must also push the image to Artifact Registry: without writer
# on the repository the build succeeds but the PUSH step fails.
echo "==> Permiso de push al repositorio de imágenes $IMAGE_REPO"
for SA in $BUILD_SAS; do
  gcloud artifacts repositories add-iam-policy-binding "$IMAGE_REPO" \
    --location="$REGION" --project="$PROJECT" \
    --member="serviceAccount:${SA}" --role=roles/artifactregistry.writer >/dev/null
  echo "    $SA: roles/artifactregistry.writer"
done
# IAM bindings take a few seconds to propagate; the build reads the zip at once.
sleep 15

echo "==> Backend -> Cloud Run: $IMAGE"
gcloud run deploy "$SERVICE" --source "$SERVER_DIR" \
  --image="$IMAGE" \
  --project="$PROJECT" --region="$REGION" --platform=managed \
  --allow-unauthenticated --min-instances=1 --max-instances=1 \
  --session-affinity --port=8080 --cpu=1 --memory=512Mi \
  --update-env-vars "ALLOWED_ORIGINS=https://midway.amarrete.com;http://localhost:5173;http://127.0.0.1:5173" \
  --update-env-vars "ALLOW_EMPTY_ORIGIN=true" \
  --update-env-vars "RECONNECT_GRACE_SECONDS=300" \
  --update-env-vars "MAX_ROOMS=1000" \
  --update-env-vars "MAX_CONNECTIONS=2100" \
  --update-env-vars "MAX_CONNECTIONS_PER_IP=20" \
  --update-env-vars "MESSAGES_PER_SECOND=20" \
  --update-env-vars "GOMEMLIMIT=400MiB"

SERVICE_URL="$(gcloud run services describe "$SERVICE" \
  --project="$PROJECT" --region="$REGION" --format='value(status.url)')"
WS_URL="wss://${SERVICE_URL#https://}/ws"
echo "    Servicio: $SERVICE_URL"
echo "    WebSocket: $WS_URL"

echo "==> Salud del backend"
for attempt in 1 2 3 4 5 6 7 8 9 10; do
  if curl -fsS "$SERVICE_URL/health" >/dev/null 2>&1; then
    echo "    $SERVICE_URL/health responde"
    break
  fi
  if [ "$attempt" = "10" ]; then
    echo "ERROR: el backend no responde en $SERVICE_URL/health" >&2
    exit 1
  fi
  sleep 5
done

echo "==> Frontend -> build de producción (con la URL del backend incrustada)"
VITE_WS_URL="$WS_URL" npm --workspace "$WEB_DIR" run build:prod

echo "==> Frontend -> Cloudflare Worker (cf deploy dist)"
(cd "$WEB_DIR" && cf deploy dist)

echo "==> Verificación: el bundle servido apunta al backend desplegado"
ASSET_PATH="$(curl -fsS "$FRONTEND_URL" | grep -oE 'assets/index-[A-Za-z0-9_-]+\.js' | head -1 || true)"
if [ -z "$ASSET_PATH" ]; then
  echo "ERROR: $FRONTEND_URL no referencia un bundle en $ASSET_PATH" >&2
  exit 1
fi
if ! curl -fsS "$FRONTEND_URL/$ASSET_PATH" | grep -q "${SERVICE_URL#https://}"; then
  echo "ERROR: el bundle servido ($ASSET_PATH) no contiene la URL del backend $SERVICE_URL" >&2
  exit 1
fi
echo "    $FRONTEND_URL/$ASSET_PATH contiene $WS_URL"

echo "OK: backend en $SERVICE_URL · frontend en $FRONTEND_URL"
