# Nối trợ lý ảo ElevenLabs (ConvAI) vào đặt lịch CRM

Mục tiêu: mỗi cuộc gọi với trợ lý ảo trên `/dat-lich` tự thành **một phiếu đặt lịch**
trong hệ thống để nhân viên gọi lại chốt deal.

## 1. Luồng hoạt động

```
Khách nói với bot (ElevenLabs)
      │  bot thu thập: họ tên, SĐT, dịch vụ, giờ muốn hẹn
      ▼
ElevenLabs gọi Webhook tool  ──POST──►  /api/public/convai/booking
      │                                   (bảo vệ bằng Authorization: Bearer <secret>)
      ▼
Backend tạo booking_request (source = 'convai')
      ▼
Hiện trong hàng đợi "Đặt lịch online" (/bookings), gắn nhãn "Trợ lý ảo",
tự refresh 30s  →  nhân viên gọi lại → bấm "Xác nhận & tạo lịch"
```

Phần backend **đã code xong**. Việc còn lại: đặt secret + cấu hình tool bên ElevenLabs.

## 2. Backend: đặt secret (bắt buộc)

Endpoint **fail-closed** — chưa đặt secret thì từ chối mọi request. Tạo 1 chuỗi ngẫu nhiên mạnh:

```powershell
# sinh secret ngẫu nhiên
node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"
```

Thêm vào file `.env` của **backend** (nơi backend thật đang chạy, không phải frontend):

```
CONVAI_WEBHOOK_SECRET=dán_chuỗi_vừa_sinh_vào_đây
```

Rồi **restart backend**. Dùng đúng chuỗi này ở bước 3 (header của tool).

> Production bắt buộc đặt. Giữ secret bí mật — ai có nó đều tạo được phiếu đặt lịch.

## 3. ElevenLabs: tạo Webhook tool

Vào agent **Medika** → mục **Agent** (hoặc tab **Tools**) → **Add Tool** → Tool Type = **Webhook**.

| Trường | Giá trị |
|---|---|
| **Name** | `luu_yeu_cau_dat_lich` |
| **Description** | `Lưu yêu cầu đặt lịch của khách vào hệ thống phòng khám. Gọi tool này MỘT LẦN khi đã có tên và số điện thoại của khách.` |
| **Method** | `POST` |
| **URL** | `https://<domain-backend-của-anh>/api/public/convai/booking` |

**Authentication → Headers**: thêm 1 header, lưu dạng **secret**:

| Header | Value |
|---|---|
| `Authorization` | `Bearer <CONVAI_WEBHOOK_SECRET ở bước 2>` |

**Body parameters** (mỗi dòng: Data Type = `string`, Value Type = **LLM Prompt**):

| Identifier | Description |
|---|---|
| `full_name` | Họ và tên khách hàng |
| `phone` | Số điện thoại khách hàng |
| `service` | Dịch vụ / nhu cầu khách quan tâm (nếu có) |
| `preferred_time` | Thời gian khách muốn hẹn. Nếu được, ghi theo ISO 8601 có múi giờ +07:00, ví dụ `2026-12-10T15:00:00+07:00` |
| `branch` | Tên chi nhánh khách muốn (nếu có) |
| `summary` | Tóm tắt ngắn nội dung khách cần |

Chỉ `full_name` và `phone` là bắt buộc; còn lại có thì gửi, không có bỏ trống.

## 4. ElevenLabs: nhắc bot gọi tool (System prompt)

Thêm vào cuối **System prompt** của agent:

```
Khi khách muốn đặt lịch hoặc để lại thông tin, hãy hỏi đủ HỌ TÊN và SỐ ĐIỆN THOẠI
(hỏi thêm dịch vụ quan tâm và thời gian mong muốn nếu khách sẵn lòng). Khi đã có tên
và số điện thoại, gọi tool luu_yeu_cau_dat_lich đúng MỘT LẦN để lưu. Sau khi lưu xong,
báo lại với khách: "Em đã ghi nhận, nhân viên sẽ gọi lại để xác nhận ạ." Không bịa
thông tin; nếu khách chưa cho số điện thoại thì chưa gọi tool.
```

## 5. Nhân viên thấy ở đâu

- Menu **Đặt lịch online** (`/bookings`) — phiếu từ bot có nhãn **"Trợ lý ảo"**, phần
  ghi chú chứa dịch vụ + giờ khách muốn + tóm tắt.
- Trang tự làm mới mỗi 30 giây → có lead mới là thấy ngay.
- Bấm **Xác nhận** → chọn bác sĩ, khớp/tạo hồ sơ bệnh nhân → tạo lịch hẹn như booking thường.

> Nếu khách không cho giờ cụ thể, phiếu mặc định đặt 09:00 sáng hôm sau để nhân viên
> gọi chốt lại; ghi chú sẽ nhắc "(gọi lại để chốt giờ chính xác)".

## 6. Lưu ý khi test / chạy thật

- **ElevenLabs gọi webhook từ server của họ**, nên URL phải **công khai** — `localhost`
  sẽ không nhận được. Khi backend còn chạy local, dùng tunnel (ngrok / cloudflared) để
  có URL https tạm rồi dán vào ô URL của tool. Chạy thật thì trỏ về domain backend đã deploy.
- Test nhanh bằng dòng lệnh (thay secret + domain):

  ```powershell
  curl -X POST "https://<domain>/api/public/convai/booking" `
    -H "Authorization: Bearer <secret>" -H "Content-Type: application/json" `
    -d '{"full_name":"Nguyễn Văn Test","phone":"0901234567","service":"trị mụn"}'
  ```

  Đúng → trả `201 {"ok":true,...}` và xuất hiện 1 phiếu trong `/bookings`. Sai secret → `401`.

## 7. Nâng cấp về sau (chưa làm)

- **Post-call webhook** của ElevenLabs (ký HMAC) để luôn lưu cả khi bot quên gọi tool,
  kèm "data collection" có cấu trúc.
- **Bắn thông báo** Zalo OA / email cho nhân viên ngay khi có lead mới (hệ thống đã có
  sẵn kênh Zalo/SMS/email để nối thêm).
