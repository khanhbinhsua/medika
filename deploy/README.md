# Deploy self-host lên VPS

Cấu hình triển khai CRM-DK lên một VPS tự quản (đang chạy tại `https://crm.dkglink.com`).
Stack: Postgres + Vault (KEK) + MinIO (S3) + backend + frontend, chạy bằng Docker Compose,
đứng sau nginx host (reverse proxy + TLS Let's Encrypt).

## File trong thư mục này

| File | Vai trò |
|---|---|
| `docker-compose.vps.prod.yml` | Compose production: secret qua `.env`, frontend chỉ bind `127.0.0.1:8090`, Vault **bền** (file storage) + sidecar tự unseal |
| `.env.vps.example` | Mẫu biến môi trường → copy thành `.env`, điền secret, `chmod 600` |
| `vault/vault.hcl` | Cấu hình Vault server (file storage, listener) |
| `vault/unseal.sh` | Sidecar tự init + unseal Vault mỗi khi khởi động lại (KEK sống qua restart) |
| `backup-db.sh` | Backup DR hằng ngày: pg_dump + tar Vault(+khoá) vào `/opt/crm-dk/backups`, giữ 14 bản |
| `nginx/crm.dkglink.com.conf` | vhost host nginx → proxy `127.0.0.1:8090` (certbot bổ sung 443) |

## Các bước (tóm tắt)

1. **Chuẩn bị VPS**: cài Docker + compose. Đồng bộ **đúng giờ hệ thống** (lệch giờ làm hỏng TLS/apt).
2. **Đẩy mã nguồn** `backend/` + `frontend/` + compose lên `/opt/crm-dk` (build tại chỗ).
   - Riêng image MinIO (`minio/minio`, `minio/mc`) nếu Docker Hub thiếu tag `latest`: `docker save` ở máy rồi `docker load` trên VPS.
3. **Secret**: `cp .env.vps.example .env`, điền giá trị, `chmod 600 .env`. Bố trí:
   ```
   /opt/crm-dk/
     docker-compose.yml        # = docker-compose.vps.prod.yml
     .env                      # secret (KHÔNG commit)
     vault/config/vault.hcl
     vault/init/unseal.sh      # chown 100:1000, chmod 700 thư mục init
     backend/  frontend/
   ```
4. **Dựng Vault trước** để lấy root token:
   ```
   docker run --rm -v <project>_vps_vaultdata:/data alpine chown -R 100:1000 /data
   docker compose up -d vault vault-unseal
   # chờ vault/init/init.txt xuất hiện → lấy root token điền vào .env (xem .env.vps.example)
   ```
5. **Dựng toàn stack**: `docker compose up -d --build` (migrate chạy tự động trước backend).
   - Trợ lý ảo ElevenLabs ở `/dat-lich`: đặt `VITE_ELEVENLABS_AGENT_ID` trong `.env` **trước khi
     build** (Vite nướng vào lúc build). Đổi giá trị sau này phải `docker compose build frontend` lại.
6. **nginx + TLS**: copy `nginx/crm.dkglink.com.conf` vào `/etc/nginx/sites-available/`, symlink sang
   `sites-enabled/`, `nginx -t` → `systemctl reload nginx`, rồi
   `certbot --nginx -d crm.dkglink.com --redirect`.
7. **Tài khoản chủ**: `backend/scripts/create-owner-account.ts` (hoặc chạy module `dist/` tương đương).
   Lần đăng nhập đầu bắt đăng ký MFA (QR).
8. **Backup**: đặt `backup-db.sh` ở `/opt/crm-dk/`, thêm cron:
   `30 2 * * * root /opt/crm-dk/backup-db.sh >> /var/log/crm-dk-backup.log 2>&1`

## Lưu ý vận hành

- **Khoá unseal + root token** nằm ở `vault/init/init.txt`. Mất file này = **không unseal được = mất
  dữ liệu mã hoá**. Backups chứa nó → **copy backups ra ngoài VPS định kỳ** (DR thật).
- Phục hồi dữ liệu bệnh nhân cần **cả** `crm_dk-*.dump` **lẫn** `vault-*.tgz` (DB + Vault/KEK).
- Compose Vault: dùng `command: ['server']` (đừng tự thêm `-config`, sẽ load 2 lần → trùng listener).
- Stack tự khởi động lại sau reboot (Docker enabled + `restart: unless-stopped`); Vault tự unseal.
- Firewall không nằm trong compose: cấu hình ở tầng VPS (mở 22/80/443 + cổng các site khác nếu dùng chung).
