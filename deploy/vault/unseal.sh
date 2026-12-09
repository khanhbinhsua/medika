#!/bin/sh
# Sidecar tự unseal Vault. Chạy liên tục: khi Vault bị seal (mới khởi động /
# reboot) thì init (lần đầu) rồi unseal bằng khoá lưu ở init.txt, và đảm bảo
# transit engine + key crm-dk-kek tồn tại. Nhờ vậy KEK sống qua mọi restart.
set -u
INIT=/vault/init/init.txt
export VAULT_ADDR="${VAULT_ADDR:-http://vault:8200}"

echo "[unseal] khởi động, VAULT_ADDR=$VAULT_ADDR"
while true; do
  vault status >/dev/null 2>&1
  rc=$?
  if [ "$rc" = "0" ]; then
    :  # đã unseal, không làm gì
  elif [ "$rc" = "2" ]; then
    # Vault đang seal
    if [ ! -f "$INIT" ]; then
      echo "[unseal] Vault chưa init — đang init (1 khoá, ngưỡng 1)"
      vault operator init -key-shares=1 -key-threshold=1 > "$INIT" 2>/dev/null
      chmod 600 "$INIT"
    fi
    UNSEAL=$(awk '/Unseal Key 1:/{print $NF}' "$INIT")
    if [ -n "$UNSEAL" ]; then
      vault operator unseal "$UNSEAL" >/dev/null 2>&1 && echo "[unseal] đã unseal Vault"
      ROOT=$(awk '/Initial Root Token:/{print $NF}' "$INIT")
      if [ -n "$ROOT" ]; then
        VAULT_TOKEN="$ROOT" vault secrets enable transit >/dev/null 2>&1 || true
        VAULT_TOKEN="$ROOT" vault write -f transit/keys/crm-dk-kek >/dev/null 2>&1 || true
      fi
    else
      echo "[unseal] CẢNH BÁO: không đọc được unseal key từ $INIT"
    fi
  else
    :  # API chưa sẵn sàng, chờ vòng sau
  fi
  sleep 10
done
