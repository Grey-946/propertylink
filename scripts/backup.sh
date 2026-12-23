#!/bin/bash
# PropertyLink daily database backup.
#
# Usage:
#   ./scripts/backup.sh
#
# Configuration (environment):
#   DATABASE_URL            e.g. postgresql://postgres:secret@localhost:5432/propertylink
#                           (falls back to pg_dump -U postgres propertylink)
#   BACKUP_DIR              Local folder for dumps (default: ./backups)
#   BACKUP_RETENTION_DAYS   Delete local dumps older than this (default: 14)
#   OBJECT_STORAGE_BUCKET   Optional S3-compatible bucket to upload to.
#                           - AWS S3:      set bucket only (AWS credentials via env/profile)
#                           - DO Spaces:   also set OBJECT_STORAGE_ENDPOINT=https://<region>.digitaloceanspaces.com
#                           - Azure Blob:  use Azurite/AzCopy separately (see docs/DEPLOYMENT.md)
#   OBJECT_STORAGE_PREFIX   Key prefix inside the bucket (default: propertylink/)
#   OBJECT_STORAGE_ENDPOINT Optional S3-compatible endpoint URL
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
BUCKET="${OBJECT_STORAGE_BUCKET:-}"
PREFIX="${OBJECT_STORAGE_PREFIX:-propertylink/}"
ENDPOINT="${OBJECT_STORAGE_ENDPOINT:-}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
FILE_NAME="propertylink-${TIMESTAMP}.dump"
FILE_PATH="${BACKUP_DIR}/${FILE_NAME}"

mkdir -p "${BACKUP_DIR}"

echo "[backup] Dumping database to ${FILE_PATH}"
if [ -n "${DATABASE_URL:-}" ]; then
  pg_dump --format=custom --compress=6 --dbname="${DATABASE_URL}" --file="${FILE_PATH}"
else
  pg_dump --format=custom --compress=6 -U postgres propertylink > "${FILE_PATH}"
fi

echo "[backup] Size: $(du -h "${FILE_PATH}" | cut -f1)"

if [ -n "${BUCKET}" ]; then
  if ! command -v aws >/dev/null 2>&1; then
    echo "[backup] ERROR: OBJECT_STORAGE_BUCKET set but aws CLI not found" >&2
    exit 1
  fi
  DEST="s3://${BUCKET}/${PREFIX}${FILE_NAME}"
  echo "[backup] Uploading to ${DEST}"
  if [ -n "${ENDPOINT}" ]; then
    aws s3 cp "${FILE_PATH}" "${DEST}" --endpoint-url="${ENDPOINT}"
  else
    aws s3 cp "${FILE_PATH}" "${DEST}"
  fi
fi

if [ "${RETENTION_DAYS}" -gt 0 ]; then
  echo "[backup] Pruning local backups older than ${RETENTION_DAYS} days"
  find "${BACKUP_DIR}" -name "propertylink-*.dump" -type f -mtime "+${RETENTION_DAYS}" -print -delete
fi

echo "[backup] Done: ${FILE_NAME}"
