#!/bin/sh
# Backup DR cho CRM-DK:
#   1) pg_dump Postgres (custom format, nén) -> crm_dk-TS.dump
#   2) tar Vault (file storage + unseal key init.txt) -> vault-TS.tgz
# Dữ liệu bệnh nhân mã hoá chỉ phục hồi được khi có CẢ hai: DB + Vault/khoá.
# Giữ 14 bản mới nhất mỗi loại. Thư mục backups chmod 700 (chứa khoá nhạy cảm).
set -eu
cd /opt/crm-dk
OUT=/opt/crm-dk/backups
mkdir -p "$OUT"
chmod 700 "$OUT"
TS=$(date +%Y%m%d-%H%M%S)

# 1) Postgres
DUMP="$OUT/crm_dk-$TS.dump"
docker compose exec -T db pg_dump -U crm_app -d crm_dk --format=custom --compress=6 > "$DUMP"

# 2) Vault (file storage + init.txt chứa unseal key + root token)
VBK="$OUT/vault-$TS.tgz"
docker run --rm \
  -v crm-dk-vps_vps_vaultdata:/v/file:ro \
  -v /opt/crm-dk/vault/init:/v/init:ro \
  -v "$OUT":/backup \
  alpine tar czf "/backup/vault-$TS.tgz" -C /v file init

chmod 600 "$DUMP" "$VBK"

# Xoay vòng: giữ 14 bản mới nhất mỗi loại.
ls -1t "$OUT"/crm_dk-*.dump 2>/dev/null | tail -n +15 | xargs -r rm -f
ls -1t "$OUT"/vault-*.tgz   2>/dev/null | tail -n +15 | xargs -r rm -f

echo "$(date '+%Y-%m-%d %H:%M:%S') OK db=$(du -h "$DUMP"|cut -f1) vault=$(du -h "$VBK"|cut -f1)"
