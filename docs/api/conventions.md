# API Conventions — IC Portal

| Status | Version | Owner FE | Owner BE | Updated    |
| ------ | ------- | -------- | -------- | ---------- |
| Draft  | 0.1     | _ชื่อ_     | _ชื่อ_     | 2026-12-14 |

กติกากลางที่ใช้กับ **ทุก endpoint** ทั้ง Upstream (Backend → BFF) และ BFF (BFF → Frontend)
ตกลงครั้งเดียว ใช้ทุก domain และ `npm run api:lint` บังคับบางข้อให้อัตโนมัติ (ดู `redocly.yaml`)
ข้อที่ BFF ต่างจาก Upstream อยู่ในหัวข้อ [BFF](#bff)

## 1. URL และ HTTP

- Prefix version: Upstream `/v1/...` ส่วน BFF `/api/v1/...`
- Resource เป็นคำนามพหูพจน์ แบบ **kebab-case** เช่น `/clients/{clientId}/call-logs` (lint บังคับ)
- ซ้อน resource ได้ไม่เกิน 2 ชั้น ถ้าลึกกว่านั้นให้ใช้ query (`/holdings?accountNo=`)
- Path/query parameter เป็น camelCase เช่น `{clientId}`, `?dueWithinDays=`
- Method:

| Method | ใช้เมื่อ                          | Idempotent               | สำเร็จตอบ                      |
| ------ | ------------------------------ | ------------------------ | ----------------------------- |
| GET    | อ่าน ห้ามมี side effect           | ✓                        | 200                           |
| POST   | สร้าง / สั่งงาน (command)         | ✗ (ใช้ `Idempotency-Key`) | 201 + `Location`, หรือ 202/204 |
| PUT    | แทนที่ทั้งก้อน                      | ✓                        | 200 / 204                     |
| PATCH  | แก้บาง field (JSON Merge Patch) | ✗                        | 200                           |
| DELETE | ลบ                             | ✓                        | 204                           |

- Command ที่ไม่ใช่ CRUD ให้ตั้งเป็นคำนามของสิ่งที่สร้าง เช่น `POST /auth/password-reset-requests` ไม่ใช้ `POST /resetPassword`

## 2. JSON

- Field เป็น **camelCase** (lint บังคับ) ส่วน enum เป็น **UPPER_SNAKE_CASE** เช่น `ACTIVE`, `THAI_EQUITY`
- **id เป็น string เสมอ** แม้ในระบบจะเป็นตัวเลข เช่น `"110001"`
- `null` กับ "ไม่มี field" ความหมายต่างกัน:
  - field ที่ `required` ต้องมีทุกครั้ง
  - field optional ที่ไม่มีข้อมูลให้ส่ง `null` เฉพาะที่ spec ระบุว่า nullable
- Array ว่างส่ง `[]` ห้ามส่ง `null`
- ห้ามส่งข้อความที่จัดรูปแล้ว ("฿ 42M", "28.33%", "14 Jul 2026", "2 days ago") ให้ส่งค่าดิบ ส่วนการจัดรูปเป็นหน้าที่ของหน้าจอ (ตามภาษาที่ผู้ใช้เลือก)
- Field ใหม่ที่ client ไม่รู้จักต้องถูกเพิ่มได้โดยไม่ breaking ฝั่งรับต้อง **ignore unknown fields**
- **ทุก field ต้องมี `description` สองภาษา** (lint บังคับด้วย `scripts/check-api-descriptions.mjs` ใน `npm run api:lint`):
  ทุก property ของ schema (ทุกระดับ รวมใน `allOf`/`oneOf`/`items`), ทุก parameter และทุก response header
  - ย่อหน้าแรกภาษาอังกฤษ บรรทัดว่าง แล้วตามด้วยย่อหน้าภาษาไทย
  - บอกความหมายทางธุรกิจ, หน่วย/รูปแบบ, เมื่อไรเป็น `null` และหน้าจอที่ใช้ถ้าช่วยให้เข้าใจ ถ้ายังเป็นคำถามเปิดให้อ้าง Q-xx ห้ามเดา
  - field ที่เป็น `$ref` อย่างเดียวให้ใส่ `description` คู่กับ `$ref` (OpenAPI 3.1 ทำได้) เพื่ออธิบายความหมายของ field นั้นเอง ไม่ใช่ของชนิดข้อมูล
  - enum ที่ค่ายังไม่ชัดให้อธิบายแต่ละค่าใน description

  ```yaml
  cashBalance:
    $ref: "../../common/schemas.yaml#/Money"
    description: |-
      Cash the client can use right now, in THB.

      เงินสดที่ลูกค้าใช้ได้ทันที (บาท)
  ```

## 3. ชนิดข้อมูลมาตรฐาน (`openapi/common/schemas.yaml`)

| ชนิด            | รูปแบบ                                                        | ตัวอย่าง                                            |
| -------------- | ------------------------------------------------------------ | ------------------------------------------------- |
| `Money`        | `{ amount: decimal-string, currency: ISO 4217 }` ห้ามใช้ float | `{ "amount": "450000000.00", "currency": "THB" }` |
| `Decimal`      | decimal string สำหรับ quantity / price / rate                 | `"657.0000"`                                      |
| `Percent`      | number สเกล **0–100** (ไม่ใช่ 0–1)                             | `12.4`                                            |
| `Timestamp`    | ISO-8601 **UTC** ลงท้าย `Z`                                   | `"2026-11-18T02:00:00Z"`                          |
| `BusinessDate` | `YYYY-MM-DD` ตามวันในไทย (Asia/Bangkok) **ปี ค.ศ.** ห้ามใช้ พ.ศ. | `"2026-12-15"`                                    |
| `AsOf`         | Timestamp ที่ระบบต้นทางอัปเดตข้อมูลล่าสุด (ไม่ใช่เวลาที่สร้าง response)   | `"2026-12-14T10:30:00Z"`                          |
| ระยะเวลา       | integer วินาที ตั้งชื่อลงท้าย `Seconds`                             | `"durationSeconds": 1080`                         |
| ประเทศ / สัญชาติ | ISO 3166-1 alpha-2                                           | `"TH"`                                            |
| เบอร์โทร        | E.164                                                        | `"+66000000002"`                                  |

> **ทำไม Money เป็น string**: float ทำให้ `0.1 + 0.2 ≠ 0.3` และ JSON parser หลายตัวตัดทศนิยม ตัวเลขเงินระดับหลายร้อยล้านจึงต้องส่งเป็น string แล้วให้ BFF แปลงเป็นตัวเลขเพื่อแสดงผลเท่านั้น

## 4. Pagination, filter, sort

- **Cursor-based**: `?limit=50&cursor=<opaque>`
  - `limit` ค่า default 50 สูงสุด 200
  - response คือ `{ "data": [...], "page": { "nextCursor": "…" | null, "total": 128 } }`
  - `total` เป็น optional ส่งเฉพาะเมื่อคำนวณได้ถูก
- **ข้อยกเว้น** หน้าจอที่มีเลขหน้า (เช่น MF insights) ใช้ `?limit=&offset=` แทน cursor และต้องส่ง `page.total` เสมอ (`nextCursor` เป็น null)
- Filter เป็น query ตามชื่อ field เช่น `?segment=UHNW&assetClass=THAI_EQUITY` ส่วนค่าหลายค่าคั่นด้วย comma
- Sort ใช้ `?sort=-aum` (`-` = มากไปน้อย) และค่าที่ใช้ได้ระบุเป็น enum ใน spec
- ค้นหาข้อความใช้ `?q=` (ขั้นต่ำ 2 ตัวอักษร)
- ตอนนี้หน้าจอกรอง/เรียง/แบ่งหน้าฝั่ง browser ([api-by-page.md](../api-by-page.md)) ถ้าข้อมูลจริงเกิน 200 แถว ต้องย้ายไปทำที่ server ตาม parameter ข้างบน
- ใช้ `?include=` เพื่อฝังข้อมูลที่เกี่ยวข้อง เพื่อเลี่ยง N+1 call เช่น `GET /v1/clients?include=allocation`

## 5. Error — RFC 9457 Problem Details

ทุก 4xx/5xx ตอบเป็น `Content-Type: application/problem+json`

```json
{
  "type": "about:blank",
  "title": "Invalid credentials",
  "status": 401,
  "detail": "Employee ID or password is incorrect.",
  "instance": "/v1/auth/token",
  "code": "AUTH_INVALID_CREDENTIALS",
  "requestId": "01JF3Z8Q4T6V7W8X9Y0Z1A2B3C",
  "errors": [{ "field": "password", "code": "REQUIRED", "message": "..." }]
}
```

- client ตัดสินใจจาก **`code`** เท่านั้น ส่วน `title`/`detail` เปลี่ยนถ้อยคำได้ตลอด
- `detail` ห้ามมี PII หรือ stack trace

| Status | ใช้เมื่อ                                          |
| ------ | ---------------------------------------------- |
| 400    | request ผิดรูป หรือ validation ไม่ผ่าน (`errors[]`) |
| 401    | ไม่มี token, token หมดอายุ หรือ token ไม่ถูกต้อง      |
| 403    | login แล้วแต่ไม่มีสิทธิ์ (เช่น ลูกค้าไม่อยู่ใน book ของ IC) |
| 404    | ไม่มี resource                                   |
| 409    | state ชนกัน (เช่น จองซ้ำ, quota เต็ม)              |
| 422    | ผ่านรูปแบบแล้วแต่ผิดกฎธุรกิจ                          |
| 423    | บัญชีถูกล็อก                                       |
| 429    | เกิน rate limit (+ `Retry-After`)               |
| 500    | ข้อผิดพลาดที่ไม่คาดคิด                               |
| 503    | ระบบปลายทางล่มหรือ timeout (+ `Retry-After` ถ้ารู้) |

**Error code catalog** (เพิ่มได้ต่อ domain ในหน้า Contract):

| code                         | status | ความหมาย                                                     |
| ---------------------------- | ------ | ------------------------------------------------------------ |
| `VALIDATION_FAILED`          | 400    | field ไม่ผ่าน ดู `errors[]`                                     |
| `AUTH_INVALID_CREDENTIALS`   | 401    | รหัสพนักงานหรือรหัสผ่านผิด (ห้ามบอกว่าผิดตัวไหน)                       |
| `AUTH_TOKEN_EXPIRED`         | 401    | access token หมดอายุ ให้ refresh                               |
| `SESSION_REQUIRED`           | 401    | (BFF) ไม่มี cookie `ic_session` หรือ session หมดแล้ว → หน้า login |
| `ORIGIN_NOT_ALLOWED`         | 403    | (BFF) request ที่เปลี่ยน state ไม่ได้มาจาก origin ของ Portal       |
| `AUTH_REFRESH_TOKEN_INVALID` | 401    | refresh token ใช้ไม่ได้ ให้ login ใหม่                            |
| `AUTH_ACCOUNT_DISABLED`      | 403    | บัญชีถูกปิดหรือไม่ใช่ IC                                            |
| `AUTH_ACCOUNT_LOCKED`        | 423    | ล็อกจากการใส่รหัสผิดหลายครั้ง                                      |
| `RESET_TOKEN_INVALID`        | 400    | ลิงก์รีเซ็ตหมดอายุ ใช้แล้ว หรือไม่มีจริง                                |
| `PASSWORD_POLICY_VIOLATION`  | 422    | รหัสใหม่ไม่ผ่านนโยบาย                                            |
| `CLIENT_NOT_FOUND`           | 404    | ไม่มีลูกค้ารหัสนี้                                                  |
| `CLIENT_NOT_IN_BOOK`         | 403    | ลูกค้าไม่ได้อยู่ในความดูแลของ IC ที่ login                            |
| `PRODUCT_NOT_FOUND`          | 404    | ไม่มีสินค้า/หุ้น/กองทุนรหัสนี้                                         |
| `CONTENT_NOT_FOUND`          | 404    | ไม่มีบทความ/ฉบับ House View/รายงานรหัสนี้                          |
| `DOCUMENT_NOT_FOUND`         | 404    | ไม่มีไฟล์รหัสนี้ หรือ IC ไม่มีสิทธิ์เห็น                                  |
| `NOTE_NOT_FOUND`             | 404    | ไม่มีโน้ตรหัสนี้ หรือเป็นโน้ตของ IC อื่น                                |
| `NOTE_EMPTY`                 | 422    | หัวข้อและเนื้อหาของโน้ตว่างทั้งคู่                                     |
| `ALERT_NOT_FOUND`            | 404    | ไม่มี risk alert นี้ ปิดไปแล้ว หรือไม่อยู่ใน book                      |
| `ALERT_NOT_DISMISSIBLE`      | 422    | alert นี้ IC กด Acknowledge ไม่ได้                               |
| `RATE_LIMITED`               | 429    | เรียกถี่เกิน                                                     |
| `UPSTREAM_UNAVAILABLE`       | 503    | ระบบปลายทางไม่ตอบ                                             |
| `PRODUCT_CLOSED`             | 409    | สินค้าปิดจองแล้ว                                                 |
| `QUOTA_EXCEEDED`             | 409    | ยอดเกินโควตาที่เหลือ                                             |
| `BOOKING_NOT_CANCELLABLE`    | 409    | เลยจุดที่ยกเลิกการจองได้แล้ว                                       |
| `IDEMPOTENCY_KEY_REUSED`     | 409    | ใช้ `Idempotency-Key` เดิมกับ body ที่ต่างไป                       |
| `BELOW_MIN_TICKET`           | 422    | ยอดต่ำกว่าขั้นต่ำของสินค้า                                          |
| `INSUFFICIENT_CASH`          | 422    | เงินสดของลูกค้าไม่พอ                                             |
| `CLIENT_NOT_READY`           | 422    | ลูกค้ายังไม่ผ่าน 4 ข้อ (`errors[]` บอกข้อที่ไม่ผ่าน)                    |
| `EVIDENCE_REQUIRED`          | 422    | ไม่มีหลักฐาน หรือหลักฐานเป็นของลูกค้าคนอื่น                            |
| `FILE_TOO_LARGE`             | 413    | ไฟล์หลักฐานใหญ่เกิน                                              |
| `FILE_TYPE_NOT_ALLOWED`      | 415    | ชนิดไฟล์หลักฐานไม่อนุญาต                                          |
| `CLIENT_TIER_NOT_ELIGIBLE`   | 422    | ลูกค้าระดับสมาชิกต่ำกว่าที่สินค้ากำหนด (Offer)                         |
| `WEBHOOK_SIGNATURE_INVALID`  | 401    | ลายเซ็น webhook ผิดหรือเก่าเกิน 5 นาที                             |
| `INTERNAL_ERROR`             | 500    | อื่น ๆ                                                         |

## 6. Header

| Header                   | ทิศทาง                        | กติกา                                                                                                                    |
| ------------------------ | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `Authorization`          | BFF → Backend                | `Bearer <accessToken>` (browser ไม่เคยเห็น token)                                                                         |
| `X-Request-Id`           | ทุกชั้น                         | BFF สร้างต่อ request (ULID/UUID) แล้วส่งต่อทุก upstream call ส่วน Backend log ค่านี้และ echo กลับใน response + `Problem.requestId` |
| `Idempotency-Key`        | POST ที่สร้างธุรกรรม             | UUID ต่อการกระทำหนึ่งครั้ง ถ้า retry ด้วย key เดิมภายใน 24 ชม. ได้ผลเดิม ไม่สร้างซ้ำ (จำเป็นสำหรับการจอง/คำสั่งซื้อ)                       |
| `Accept-Language`        | ทุก request                   | `th` หรือ `en` (default `th`) ใช้กับข้อความที่ server แปล                                                                     |
| `Retry-After`            | 429 / 503                    | วินาที                                                                                                                    |
| `Deprecation` / `Sunset` | response ของ endpoint ที่จะเลิก | ตาม RFC 9745 / RFC 8594                                                                                                 |

## 7. Auth และ Data scope

- **Backend เป็นเจ้าของ identity** ผ่าน `POST /v1/auth/token` ซึ่งคืน access + refresh token ให้ BFF
- BFF เก็บ token ไว้ฝั่ง server แล้วให้ browser ถือแค่ cookie `ic_session` (`HttpOnly; Secure; SameSite=Lax`) ห้ามเก็บ token ใน localStorage/sessionStorage ([architecture.md §7](../architecture.md))
- BFF ต้องยืนยันตัวเองกับ Backend ด้วย (client credentials หรือ mTLS ซึ่งเป็น Open question ของ Auth)
- **Data scope อยู่ที่ Backend**: ทุก endpoint กรองข้อมูลตาม IC ใน token ห้ามรับ `icId` จาก client มากรอง ถ้าลูกค้าไม่อยู่ใน book ของ IC ให้ตอบ 403 `CLIENT_NOT_IN_BOOK`
- BFF ตรวจ `Origin` ของ request ที่เปลี่ยน state (POST/PUT/PATCH/DELETE) ต้องเป็น origin ของ Portal เท่านั้น (กัน CSRF ร่วมกับ SameSite)

## 8. PII และความปลอดภัยของข้อมูล

- ส่ง **เฉพาะ field ที่ requirement ระบุ** เพราะการซ่อนใน UI ไม่ได้ทำให้ข้อมูลหายจาก response (ดู DevTools)
- field ที่เป็นข้อมูลส่วนบุคคลติด `x-pii: true` ใน spec และ **ห้าม log ค่า** ทั้ง BFF และ Backend
- ถ้าต้อง mask ตามสิทธิ์ผู้ใช้ Backend ต้อง mask มาให้ ฝั่ง Frontend ทำแค่ privacy mode บนจอ
- รหัสผ่านและ token เป็น `writeOnly` ห้ามอยู่ใน response, log หรือ error

## 9. ความสดของข้อมูล (Freshness tier)

ใช้ tier เดียวกับ [api-by-page.md](../api-by-page.md#ความถี่การอัปเดตข้อมูล) และระบุใน `description` ของทุก operation

| Tier         | ความหมาย                           | สิ่งที่ API ต้องทำ                                                                    |
| ------------ | ---------------------------------- | -------------------------------------------------------------------------------- |
| Push         | ต้องรู้ทันที (สถานะคำสั่งซื้อ, margin call) | webhook เข้า BFF หรือ event stream แล้ว BFF push ต่อด้วย SSE (ออกแบบใน domain Orders) |
| Poll 1–5 นาที | หน้าจอดึงซ้ำเป็นรอบ                    | รองรับ `ETag`/`If-None-Match` (ตอบ 304) เพื่อประหยัด                                 |
| Daily        | เปลี่ยนวันละครั้งหรือเมื่อปิดตลาด           | ทุก response มี `asOf` และ cache ที่ BFF ได้                                          |
| On page open | ดึงครั้งเดียวต่อการเปิดหน้า               | —                                                                                |
| On save      | ผลกลับทันทีตอนบันทึก                    | ตอบ resource ที่สร้างหรือแก้แล้วกลับมาเลย                                               |

## 10. NFR เริ่มต้น (ปรับได้ต่อ domain)

| เรื่อง         | เป้า                                                                                    |
| ------------ | -------------------------------------------------------------------------------------- |
| Latency      | Upstream p95 ≤ 500 ms (list ≤ 800 ms) · BFF timeout ต่อ call 8 s (`REQUEST_TIMEOUT_MS`) |
| Availability | ตาม SLA ระบบหลังบ้าน (ยังไม่ได้ระบุ) โดยเฉพาะเวลาตลาดเปิด                                     |
| Rate limit   | ต่อ IC และต่อ BFF client ต้องตกลงตัวเลข ส่วน login จำกัดตาม IP + employeeId                  |
| Payload      | response ≤ 1 MB ถ้าใหญ่กว่านั้นให้แบ่งหน้า                                                     |
| Compression  | รองรับ `gzip`/`br`                                                                      |

## 11. Versioning และการเปลี่ยนแปลง

**Non-breaking** (ขึ้น minor ได้เลย): เพิ่ม endpoint, เพิ่ม field ใน response, เพิ่ม optional parameter

**Breaking** (ต้องขึ้น major หรือทำ deprecation):

- ลบ/เปลี่ยนชื่อ field หรือ endpoint
- เปลี่ยนชนิดหรือหน่วย
- ทำให้ field ที่เคย optional เป็น required ใน request
- เพิ่มค่า enum ใน **response** ที่ client อาจไม่รองรับ (ต้องแจ้งล่วงหน้า และ client ต้อง fallback ค่าที่ไม่รู้จักได้)

การเลิกใช้ endpoint: ใส่ `deprecated: true` ใน spec + header `Deprecation`/`Sunset` และให้เวลาย้ายอย่างน้อย 1 sprint

## 12. Webhook (Backend → BFF)

ใช้เมื่อข้อมูลเปลี่ยนจากนอก Portal (แอปลูกค้า, หลังบ้าน, ตลาด) และหน้าจอต้องรู้ทันที
อธิบายไว้ใน `webhooks:` ของ upstream spec (OpenAPI 3.1)

| เรื่อง     | กติกา                                                                                                                         |
| -------- | ---------------------------------------------------------------------------------------------------------------------------- |
| ปลายทาง  | `POST {portal}/api/v1/webhooks/backend` จุดเดียว แยกชนิดด้วย `type`                                                              |
| Envelope | `{ eventId, type, occurredAt, icId, resource: { type, id, version }, data }` โดย `data` เป็น **snapshot ล่าสุดทั้งก้อน** ไม่ใช่ diff |
| ชื่อ event | `<resource>.<past_tense>` เช่น `booking.created`, `order.status_changed`                                                      |
| ลายเซ็น   | `X-Webhook-Signature: t=<unix>,v1=<hex>` โดย v1 = HMAC-SHA256(secret, `"<t>.<raw body>"`) BFF ปฏิเสธถ้า `t` ห่างเกิน 5 นาที       |
| Secret   | แยกต่อ environment เวลาเปลี่ยนให้ใช้ได้ 2 ตัวพร้อมกันช่วงหนึ่ง                                                                           |
| การส่ง    | at-least-once BFF ตอบ `204` ภายใน 3 วินาที ถ้าไม่ได้ 2xx ให้ retry แบบ exponential backoff สูงสุด 24 ชม.                             |
| ซ้ำ       | BFF dedupe ด้วย `eventId` (เก็บ ≥ 24 ชม.) ถ้าซ้ำตอบ `204` เฉย ๆ                                                                  |
| ลำดับ     | ไม่การันตี BFF เทียบ `resource.version` แล้วทิ้ง event ที่เก่ากว่าที่ถืออยู่                                                                 |
| ตอบกลับ   | `204` รับแล้ว · `400` payload ผิด (ไม่ต้อง retry) · `401` ลายเซ็นผิด · `5xx` ให้ retry                                               |
| ตกหล่น    | (ข้อเสนอ) `GET /v1/events?since=<eventId>` ให้ BFF ดึงย้อนหลังหลัง restart                                                         |
| Network  | BE ต้องเรียกเข้า BFF ได้ (IP allowlist / mTLS ตามที่ IT Security กำหนด)                                                            |

## 13. Server-Sent Events (BFF → Browser)

- `GET /api/v1/events` (`text/event-stream`) หนึ่ง connection ต่อแท็บ
- ส่งเฉพาะ event ของ IC ที่ login (`icId` ตรงกัน) และ event ที่ไม่ผูกกับ IC (`icId: null`)
- แต่ละข้อความมี `id:` `event:` `data:` (JSON บาง ๆ) ส่ง `: ping` ทุก 25 วินาที
- reconnect ใช้ `Last-Event-ID` ถ้า BFF ไม่มี event ช่วงนั้นแล้ว ส่ง `event: resync` ให้หน้าจอโหลดใหม่ทั้งหมด
- หน้าจอใช้ event เพื่อ `invalidateQueries` แล้ว refetch ไม่ใช้ `data` แทนข้อมูลจริง
- SSE หลุด → `useEndpoint` เปิด poll ทุก 60 วินาทีจนต่อได้
- BFF หลาย instance → กระจาย event ผ่าน Redis pub/sub

## 14. Upload ไฟล์

- `multipart/form-data` แยก endpoint จากการสร้าง resource (อัปโหลดก่อน ได้ id แล้วค่อยอ้างใน request ถัดไป)
- จำกัดขนาดและชนิดไฟล์ฝั่ง server ตอบ `413 FILE_TOO_LARGE` / `415 FILE_TYPE_NOT_ALLOWED`
- BFF stream ต่อไปที่ upstream ไม่เก็บไฟล์เอง
- ไฟล์ที่อัปโหลดแล้วไม่ถูกอ้างภายใน 24 ชม. ให้ BE ลบทิ้ง

## 15. ไฟล์ให้ดาวน์โหลด (PDF / XLSX)

- ข้อมูลที่มีไฟล์ส่ง `DocumentRef` (`documentId`, `kind`, `fileName`, `mediaType`, `sizeBytes`) **ไม่ส่ง URL ของไฟล์**
- ไฟล์ทุกประเภทดาวน์โหลดผ่าน endpoint เดียว: `GET /v1/documents/{documentId}/content`
  - ใช้ Bearer token และตรวจสิทธิ์เหมือน endpoint อื่น
  - ตอบไฟล์ตรง ๆ พร้อม `Content-Disposition`, `Content-Length`, `ETag` และรองรับ `Range`
  - ไม่มีไฟล์หรือไม่มีสิทธิ์ ตอบ 404 `DOCUMENT_NOT_FOUND`
- ไฟล์ของ `documentId` หนึ่ง **ห้ามเปลี่ยน** ถ้ามีฉบับใหม่ให้ออก id ใหม่ BFF จึง cache ตาม `ETag` ได้
- BFF ให้ browser เปิดที่ `GET /api/v1/documents/{documentId}?disposition=inline|attachment`
  - ใช้ cookie session เปิดในแท็บใหม่หรือเป็นลิงก์ดาวน์โหลดได้เลย token ไม่หลุดไปที่ browser
  - BFF stream ต่อ ไม่เก็บไฟล์เอง
- ดาวน์โหลดหลายไฟล์เป็น ZIP: `GET /api/v1/documents/package?ids=…` BFF ประกอบ ZIP เอง ถ้าไฟล์ใดดึงไม่ได้ให้ล้มทั้งชุด

## BFF

BFF contract ใช้กติกาทั้งหมดข้างบน **ยกเว้น**:

| เรื่อง            | Upstream                            | BFF                                                                                  |
| --------------- | ----------------------------------- | ------------------------------------------------------------------------------------ |
| จำนวนเงิน        | `Money` (decimal string + currency) | `number` เป็นบาท ชื่อลงท้าย `Thb` (`aumThb`) ใช้แสดงผลเท่านั้น ห้ามใช้คำนวณการจอง              |
| รูปร่าง           | ตาม domain (1 resource ต่อ endpoint) | ตามหน้าจอ (รวมหลาย upstream call)                                                     |
| Partial failure | error ทั้ง call                       | endpoint แบบ aggregate ส่ง `unavailable: ["topHoldings"]` แล้วหน้าจอแสดง error เฉพาะส่วน |
| ชื่อลูกค้า          | ส่งแค่ `clientId`                     | BFF join `clientName` ให้                                                             |
| Auth            | Bearer token                        | Cookie `ic_session`                                                                  |
| Risk profile    | ระดับจากระบบต้นทาง (`level`)          | 3 กลุ่มที่หน้าจอใช้ (`CONSERVATIVE`/`MODERATE`/`AGGRESSIVE`)                               |
| ยอดใน Orders    | `Money` สกุลของสินค้า                  | `number` สกุลของ book (`currency` อยู่ที่ book) เพราะการจองคิดเป็นสกุลสินค้า BE ตรวจซ้ำทุกครั้ง    |
| สถานะที่คำนวณได้   | ส่งข้อมูลดิบ                            | BFF คำนวณให้ เช่น `phase` ของ book และ `cancellable` ของการจอง                         |
| Push            | Webhook เข้า BFF                     | SSE ไปที่ browser                                                                      |

ฝั่ง Frontend อ่าน BFF ผ่าน `defineEndpoint({ mock, http })` + zod schema ([architecture.md §4](../architecture.md))
schema ของ zod ต้องตรงกับ BFF contract
