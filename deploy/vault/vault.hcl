# Vault chế độ server bền (không còn dev-mode). Dữ liệu (gồm transit KEK) lưu
# trên đĩa tại /vault/file -> sống qua restart/reboot. Unseal tự động do
# sidecar vault-unseal thực hiện bằng khoá lưu ở /vault/init/init.txt.
ui = false
disable_mlock = true

storage "file" {
  path = "/vault/file"
}

listener "tcp" {
  address     = "0.0.0.0:8200"
  tls_disable = 1
}

api_addr = "http://vault:8200"
