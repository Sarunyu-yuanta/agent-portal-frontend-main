# API Contract — Orders

## ข้อมูลเอกสาร

| หัวข้อ             | ค่า                                                                                                                                                                           |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Domain           | Orders (จองซื้อ, คำสั่งซื้อ, ความพร้อม 4 ข้อ, คำขอเอกสาร, หลักฐาน, Offer, รายการซื้อขาย, FX) + Webhook จาก Backend                                                                      |
| Status           | Draft                                                                                                                                                                        |
| Upstream version | 0.1.0                                                                                                                                                                        |
| BFF version      | 0.1.0                                                                                                                                                                        |
| Requirement      | [requirements/orders.md](../requirements/orders.md)                                                                                                                          |
| Swagger UI       | `/api-docs` → "Upstream API" tag **Orders** + ส่วน **Webhooks** (tag **Order webhooks**) · "BFF API" tag **Orders**, **Events**                                               |
| OpenAPI (ไฟล์)    | `docs/api/openapi/upstream/paths/orders.yaml` · `upstream/components/orders.yaml` · `upstream/webhooks/orders.yaml` · `bff/paths/orders.yaml` · `bff/components/orders.yaml` |
| กติกากลาง         | [conventions.md](../conventions.md) §12 Webhook, §13 SSE, §14 Upload                                                                                                         |
| Base URL         | Dev: _รอ BE_ · UAT: _รอ BE_ · Prod: _รอ BE_                                                                                                                                  |

## Upstream endpoints (Backend implement)

ทุก endpoint ใช้ Bearer token และกรองตาม IC ใน token ส่วนการเขียนทุกตัวต้องมี `Idempotency-Key`

| Method | Path                                                                         | Summary                                                                              | Tier           | Requirement      | Status |
| ------ | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | -------------- | ---------------- | ------ |
| GET    | `/v1/order-books?desk=`                                                      | book ของโต๊ะ: เงื่อนไข ยอดของ IC ยอดรวม IC อื่น โควตา                                     | Push + poll    | O-OR-01          | Draft  |
| GET    | `/v1/order-books/{productId}`                                                | book เดียว + การจองของ IC + คำสั่งซื้อ                                                    | Push           | O-OR-02          | Draft  |
| GET    | `/v1/bookings?clientId=&productId=&desk=&q=`                                 | การจองของ IC (แบ่งหน้า; ไม่ใส่ `clientId` = ทั้ง book) + `accountNo` + คำสั่งซื้อที่ถือ (`order`) | Push           | O-OR-03, O-OR-13 | Draft  |
| POST   | `/v1/bookings`                                                               | จอง (QUOTA ได้ order SENT กลับมาด้วย)                                                   | On save        | O-OR-04          | Draft  |
| POST   | `/v1/bookings/{bookingId}/cancellation`                                      | ยกเลิกการจอง                                                                          | On save        | O-OR-05          | Draft  |
| GET    | `/v1/order-readiness?productId=`                                             | ผล 4 ข้อรายลูกค้า (ไม่ใส่ `clientId` = ทั้ง book)                                           | Push + On open | O-OR-06          | Draft  |
| GET    | `/v1/requirement-requests`                                                   | คำขอเอกสารที่ส่งไปแล้ว                                                                   | Push           | O-OR-07          | Draft  |
| POST   | `/v1/requirement-requests`                                                   | ส่งลูกค้าไปกรอก Wealth Declare / Risk Consent                                           | On save        | O-OR-07          | Draft  |
| POST   | `/v1/order-evidence` (multipart)                                             | อัปโหลดหลักฐาน หรืออ้างสายจาก Call log → `evidenceId`                                    | On save        | O-OR-08          | Draft  |
| GET    | `/v1/proposals?productId=&clientId=&asset=&desk=`                            | Offer ที่ส่งไปแล้ว (`asset=MUTUAL_FUND` สำหรับแท็บกองทุน)                                   | On open        | O-OR-09, O-OR-15 | Draft  |
| POST   | `/v1/proposals`                                                              | ส่ง Offer (หลายลูกค้า × หลายช่องทาง) · 422 ถ้าลูกค้าต่ำกว่า `minTier`                         | On save        | O-OR-09          | Draft  |
| GET    | `/v1/transactions?asset=&status=&side=&channel=&clientId=&q=&limit=&offset=` | รายการซื้อขาย Stock/TFEX/กองทุน (มีเลขหน้า, `accountNo` ต่อรายการ)                         | Push + poll    | O-OR-10          | Draft  |
| GET    | `/v1/fx-rates?pair=USDTHB`                                                   | อัตราแลกเปลี่ยน                                                                         | Daily          | O-OR-11          | Draft  |
| GET    | `/v1/order-activities?since=`                                                | กิจกรรมของ book ทั้งหมดของ IC (กระดิ่ง)                                                   | On open + Push | O-OR-14          | Draft  |

เงินสดของลูกค้าใช้ `GET /v1/clients/{clientId}/portfolio-summary` จาก domain Clients (Q-OR-03)

## Webhooks (Backend → BFF)

Backend ส่ง `POST https://{portal}/api/v1/webhooks/backend` พร้อม `X-Webhook-Signature` (กติกาเต็มใน conventions §12)

| `type`                       | เกิดเมื่อ                                                          | `data`                                   | แทน timer ใน FE                                    | Requirement |
| ---------------------------- | --------------------------------------------------------------- | ---------------------------------------- | -------------------------------------------------- | ----------- |
| `booking.created`            | มีการจองใหม่ ทั้งจากแอปลูกค้า (`placedVia: APP`) และที่ IC จองใน Portal | `Booking`                                | —                                                  | O-OR-12     |
| `booking.cancelled`          | การจองถูกยกเลิก (จากที่ไหนก็ได้)                                      | `Booking`                                | —                                                  | O-OR-12     |
| `order.status_changed`       | หลังบ้านสร้างคำสั่ง basket / รับงาน / ตอบผล (COMPLETED, REJECTED)     | `Order`                                  | `BACKOFFICE_PICKUP_MS`, `SUBMISSION_TURNAROUND_MS` | O-OR-12     |
| `requirement.completed`      | ลูกค้ากรอกเอกสารที่ถูกขอครบ                                          | `{ request, readiness }`                 | `REQUIREMENT_TURNAROUND_MS`                        | O-OR-12     |
| `transaction.status_changed` | รายการซื้อขายใหม่ หรือสถานะเปลี่ยน (MATCHED / PARTIAL / CANCELLED)    | `Transaction`                            | —                                                  | O-OR-12     |
| `order_book.updated`         | ยอด/โควตาเปลี่ยน หรือสินค้าเปิด/ปิดจอง (`icId: null` = ส่งให้ทุก IC)      | `{ status, quotaUsed, allIcsBooked, … }` | —                                                  | O-OR-12     |

BFF ตอบ `204` (รวมกรณีซ้ำ) · `400` payload ผิด · `401` ลายเซ็นผิด · `5xx` ให้ retry

## BFF endpoints (FE implement)

| Method | Path                                           | ใช้ที่หน้าจอ                                        | Upstream ที่เรียก                                                                                            | แทนที่ใน FE                                   |
| ------ | ---------------------------------------------- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| GET    | `/api/v1/order-books?desk=`                    | Order Management แท็บโต๊ะ                         | `/v1/order-books?desk=`                                                                                   | `bookableProductsForDesk`, ค่าโควตา/ขั้นต่ำคงที่  |
| GET    | `/api/v1/order-books/{productId}`              | หน้า order book                                  | `/v1/order-books/{id}`, `/v1/proposals`, `/v1/requirement-requests`, `/v1/fx-rates`, `/v1/clients` (ขนาน) | `useOrderBook`                              |
| GET    | `/api/v1/order-readiness?productId=`           | ฟอร์มจอง (เลือกลูกค้า, 4 ข้อ)                        | `/v1/order-readiness` + ชื่อลูกค้า                                                                            | `useRosterReadiness`, `clientReadiness`     |
| GET    | `/api/v1/clients/{clientId}/bookings`          | Client Full Profile → Orders                    | `/v1/bookings?clientId=` + ชื่อสินค้า                                                                         | `seedBookings`                              |
| POST   | `/api/v1/bookings`                             | ฟอร์มจอง → ยืนยัน                                  | `POST /v1/bookings`                                                                                       | `placeOrder`                                |
| POST   | `/api/v1/bookings/{bookingId}/cancellation`    | รายละเอียดการจอง → ยกเลิก                         | `POST /v1/bookings/{id}/cancellation`                                                                     | `cancelBooking`                             |
| POST   | `/api/v1/order-evidence`                       | ฟอร์มจอง → หลักฐาน                                | `POST /v1/order-evidence` (stream)                                                                        | ไฟล์ที่ตอนนี้ไม่ได้เก็บ                             |
| POST   | `/api/v1/requirement-requests`                 | ฟอร์มจอง → ส่งคำขอ                                | `POST /v1/requirement-requests`                                                                           | `sendRequirementRequest`                    |
| GET    | `/api/v1/proposals?clientId=&productId=&desk=` | หน้าลูกค้า → Orders, chip "ส่ง Proposal แล้ว"        | `/v1/proposals` + ชื่อลูกค้า                                                                                  | `seedProposals`                             |
| GET    | `/api/v1/orders/records`                       | แท็บ "ทั้งหมด", แท็บโต๊ะ, หน้าลูกค้า → Orders           | `/v1/transactions`, `/v1/bookings`, `/v1/proposals`, `/v1/clients` (ขนาน แล้วรวม เรียง แบ่งหน้า)              | `buildAllRows`, การอ่านทีละ book              |
| GET    | `/api/v1/order-activities`                     | กระดิ่งแจ้งเตือน (แถวของ Orders)                    | `/v1/order-activities?since=` + ชื่อ                                                                        | `useOrderNotificationFeed`                  |
| POST   | `/api/v1/proposals`                            | Send Proposal                                   | `POST /v1/proposals`                                                                                      | `sendProposal`                              |
| GET    | `/api/v1/transactions?asset=`                  | แท็บ Transactions (ทุกโต๊ะ + แท็บ Orders ในหน้าลูกค้า) | `/v1/transactions` + ชื่อลูกค้า; แท็บกองทุนรวม `/v1/proposals?asset=MUTUAL_FUND` เป็นแถว `kind = PROPOSAL`       | `transactionsEndpoint`, `TransactionsPanel` |
| GET    | `/api/v1/events` (SSE)                         | ทุกหน้าใน Order Management, หน้าลูกค้า               | — (ป้อนจาก webhook)                                                                                        | timer 3 ตัวใน `orders-context.tsx`           |
| POST   | `/api/v1/webhooks/backend` (ภายใน)             | — (Backend เรียก ไม่ใช่ browser)                   | —                                                                                                         | —                                           |

SSE → `invalidateQueries`:

| event                                     | query ที่ refetch                                                 |
| ----------------------------------------- | --------------------------------------------------------------- |
| `booking.created` / `.cancelled`          | order book (`productId`), รายการโต๊ะ, การจองของลูกค้า (`clientId`) |
| `order.status_changed`                    | order book, การจองของลูกค้า                                       |
| `requirement.completed`                   | readiness (`productId`), order book                             |
| `transaction.status_changed`              | transactions (`asset`)                                          |
| `order_book.updated`                      | รายการโต๊ะ, order book                                           |
| `booking.*` / `order.*` / `transaction.*` | + `/orders/records`, `/order-activities`                        |
| `resync`                                  | ทุก query ที่หน้าจอแสดง (BFF ส่งย้อนจาก `Last-Event-ID` ไม่ได้)         |

## Error codes เฉพาะ domain

| code                        | status | เมื่อไร                                   | หน้าจอทำอะไร                     |
| --------------------------- | ------ | --------------------------------------- | ------------------------------- |
| `PRODUCT_CLOSED`            | 409    | สินค้าปิดจองระหว่างที่ IC กรอกฟอร์ม            | แจ้งในฟอร์ม แล้วรีเฟรช book         |
| `QUOTA_EXCEEDED`            | 409    | โควตาเหลือไม่พอ (IC อื่นจองตัดหน้า)           | แสดงยอดที่ยังจองได้ใหม่ใต้ช่องจำนวนเงิน |
| `BOOKING_NOT_CANCELLABLE`   | 409    | หลังบ้านรับงานไปแล้ว                        | ปิด modal แล้วรีเฟรช ปุ่มยกเลิกหายไป  |
| `IDEMPOTENCY_KEY_REUSED`    | 409    | key เดิมแต่ body ต่าง                      | บั๊กฝั่ง FE: log แล้วแสดง error ทั่วไป |
| `BELOW_MIN_TICKET`          | 422    | ยอดต่ำกว่าขั้นต่ำ                            | ข้อความใต้ช่องจำนวนเงิน             |
| `INSUFFICIENT_CASH`         | 422    | เงินสดลูกค้าไม่พอ                           | ข้อความใต้ช่องจำนวนเงิน             |
| `CLIENT_NOT_READY`          | 422    | 4 ข้อไม่ผ่าน (`errors[]` บอกข้อ)            | รีเฟรช readiness แล้วแสดงข้อที่ไม่ผ่าน |
| `EVIDENCE_REQUIRED`         | 422    | ไม่มีหลักฐาน / หลักฐานเป็นของลูกค้าอื่น          | กลับไปที่ส่วนหลักฐาน                 |
| `FILE_TOO_LARGE`            | 413    | ไฟล์หลักฐานใหญ่เกิน                         | แจ้งขนาดสูงสุด                     |
| `FILE_TYPE_NOT_ALLOWED`     | 415    | ชนิดไฟล์ไม่อนุญาต                           | แจ้งชนิดที่รับ                       |
| `CLIENT_TIER_NOT_ELIGIBLE`  | 422    | มีลูกค้าใน Offer ต่ำกว่า `minTier`           | แจ้งชื่อลูกค้า ไม่มีอะไรถูกส่ง           |
| `WEBHOOK_SIGNATURE_INVALID` | 401    | (Backend → BFF) ลายเซ็นผิดหรือเก่าเกิน 5 นาที | — (BFF log + alert)             |

## Flow สำคัญ

### 1. IC จองสินค้าแบบ Quota

```mermaid
sequenceDiagram
  participant FE as Portal (browser)
  participant BFF
  participant BE as Backend
  FE->>BFF: POST /api/v1/order-evidence (file)
  BFF->>BE: POST /v1/order-evidence (stream)
  BE-->>BFF: 201 { evidenceId: ev-7f3a91 }
  BFF-->>FE: 201
  FE->>BFF: POST /api/v1/bookings { productId, clientId, amount: 1000000, evidenceId }<br/>Idempotency-Key: k1
  BFF->>BE: POST /v1/bookings { amount: { "1000000.00", THB } }<br/>Idempotency-Key: k1
  Note over BE: ตรวจ 4 ข้อ, ขั้นต่ำ, โควตา (lock), เงินสด, หลักฐาน
  BE-->>BFF: 201 { booking bk-1005, order sub-1005 SENT }
  BFF-->>FE: 201 (cancellable: true)
  BE--)BFF: webhook booking.created + order_book.updated
  BFF--)FE: SSE → refetch book (แท็บอื่น/IC อื่นเห็นยอดใหม่)
```

### 2. Basket ครบ → หลังบ้านส่ง → ผลกลับมา

```mermaid
sequenceDiagram
  participant FE as Portal (browser)
  participant BFF
  participant BE as Backend
  participant BO as Back office
  Note over BE: ยอดรอบนี้ถึงเป้า (phase READY)
  BO->>BE: สร้างคำสั่งซื้อจาก basket
  BE--)BFF: webhook order.status_changed (PROCESSING)
  BFF--)FE: SSE → refetch (phase PROCESSING, ปุ่มยกเลิกหาย)
  BO->>BE: ผลจากผู้ออก
  BE--)BFF: webhook order.status_changed (COMPLETED)
  BE--)BFF: webhook order_book.updated (รอบใหม่ยอด 0)
  BFF--)FE: SSE → refetch (phase COMPLETED)
```

### 3. ลูกค้าจองเองผ่านแอป

```mermaid
sequenceDiagram
  participant App as แอปลูกค้า
  participant BE as Backend
  participant BFF
  participant FE as Portal (IC ที่ดูแล)
  App->>BE: จอง
  BE--)BFF: webhook booking.created (placedVia APP, icId IC-000231)
  BFF->>BFF: ตรวจลายเซ็น, dedupe eventId, เทียบ version
  BFF-->>BE: 204
  BFF--)FE: SSE booking.created (เฉพาะ IC-000231)
  FE->>BFF: GET /api/v1/order-books/{productId}
  BE--)BFF: webhook order_book.updated (icId null)
  BFF--)FE: SSE ถึงทุก IC → refetch รายการโต๊ะ
```

### 4. ส่งคำขอเอกสาร → ลูกค้ากรอกครบ

```mermaid
sequenceDiagram
  participant FE as Portal (browser)
  participant BFF
  participant BE as Backend
  participant C as ลูกค้า
  FE->>BFF: POST /api/v1/requirement-requests { clientId 110002, keys [ACKNOWLEDGE] }
  BFF->>BE: POST /v1/requirement-requests
  BE-->>BFF: 201 rq-0102 SENT
  BFF-->>FE: 201
  BE->>C: แจ้งลูกค้า (ช่องทางตาม Q-OR-11)
  C->>BE: กรอก Wealth Declare
  BE--)BFF: webhook requirement.completed { request COMPLETED, readiness READY }
  BFF--)FE: SSE → refetch readiness → ปุ่มจองกดได้
```

### 5. Webhook ซ้ำ / มาผิดลำดับ / SSE หลุด

```mermaid
sequenceDiagram
  participant BE as Backend
  participant BFF
  participant FE as Portal (browser)
  BE--)BFF: order.status_changed sub-1005 v3 (COMPLETED)
  BFF-->>BE: 204 (ถือ v3)
  BE--)BFF: order.status_changed sub-1005 v2 (PROCESSING) — มาช้า
  BFF-->>BE: 204 แต่ทิ้ง (v2 < v3)
  BE--)BFF: order.status_changed v3 ซ้ำ (retry, eventId เดิม)
  BFF-->>BE: 204 แต่ทิ้ง (eventId ซ้ำ)
  Note over FE,BFF: SSE หลุด → useEndpoint poll ทุก 60 วิ
  FE->>BFF: GET /api/v1/events (Last-Event-ID: evt_…)
  BFF--)FE: replay event ที่ค้าง หรือ event: resync → refetch ทั้งหมด
```

## Decision log

| วันที่        | การตัดสินใจ                                                                                                                                                                                                                            | เหตุผล                                                                                                                                         | ผู้ตัดสินใจ         |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 2026-12-14 | สิ่งที่เกิดนอก Portal ส่งเป็น **webhook** จาก Backend มาที่ BFF แล้ว BFF ส่งต่อด้วย **SSE** + poll 60 วิ เป็นทางสำรอง                                                                                                                               | ลูกค้าจองผ่านแอปได้ และหลังบ้านเปลี่ยนสถานะเอง poll อย่างเดียวช้าและเปลือง                                                                                | FE + ผู้ใช้        |
| 2026-12-14 | ใช้ endpoint รับ webhook จุดเดียว + envelope เดียว + `data` เป็น snapshot ทั้งก้อน                                                                                                                                                            | ง่ายต่อการ dedupe/เรียงลำดับ ไม่ต้องรวม diff                                                                                                        | FE (รอ BE ยืนยัน) |
| 2026-12-14 | Backend ส่ง `booking.created` แม้การจองมาจาก Portal เอง                                                                                                                                                                                | ทุก instance/แท็บเห็นตรงกันโดยไม่ต้องมีทางพิเศษ                                                                                                       | FE (รอ BE ยืนยัน) |
| 2026-12-14 | ผล 4 ข้อ ณ ตอนจองเป็นของ Backend (`checks` ใน Booking) FE ไม่ส่ง snapshot                                                                                                                                                                | FE ปลอมได้ หลักฐานต้องมาจากฝั่งที่ตรวจจริง                                                                                                            | FE              |
| 2026-12-14 | หลักฐานอัปโหลดแยกก่อน แล้วอ้าง `evidenceId` ตอนจอง                                                                                                                                                                                        | การจองเป็น JSON ล้วน retry ง่าย ไฟล์ใหญ่ไม่ต้องส่งซ้ำ                                                                                                  | FE              |
| 2026-12-14 | ยอดของ IC อื่นเป็นตัวเลขรวมเดียว ไม่ส่งรายการ                                                                                                                                                                                               | UI แสดงแค่ยอดรวม และไม่ควรเห็นลูกค้าของ IC อื่น                                                                                                      | FE (รอ BA/PO)   |
| 2026-12-14 | ไม่มี endpoint ปฏิเสธ Offer และไม่มี Voice AI                                                                                                                                                                                             | UI ไม่มีปุ่มปฏิเสธ (ผลของ Offer คำนวณจากการจอง) · Voice AI ยัง "เร็ว ๆ นี้"                                                                            | FE              |
| 2026-12-14 | คำขอเอกสารไม่มีช่องทางให้ IC เลือก                                                                                                                                                                                                        | UI ปัจจุบันไม่มีตัวเลือกช่องทาง Backend เลือกเอง (Q-OR-11)                                                                                             | FE              |
| 2026-12-14 | `phase` ของ book และ `cancellable` ของการจองคำนวณที่ BFF                                                                                                                                                                               | กฎอยู่ที่เดียว หน้าจอไม่ต้องรู้ว่า desk ไหนยกเลิกได้ถึงตอนไหน                                                                                               | FE              |
| 2026-12-14 | รายการซื้อขายใช้เลขหน้า (`offset` + `total`) แทน cursor                                                                                                                                                                                  | หน้าจอมีเลขหน้าและเลือกขนาดหน้า 10/25/50/100                                                                                                       | FE              |
| 2026-12-14 | แท็บกองทุน: BFF รวม Offer เข้ากับรายการซื้อขายเป็นแถว `kind = PROPOSAL` และแบ่งหน้าหลังรวม                                                                                                                                                     | UI แสดง Offer ในรายการเดียวกัน สถานะ "ส่ง Proposal แล้ว" ถ้าแยกสอง endpoint จะแบ่งหน้าไม่ได้                                                           | FE              |
| 2026-12-14 | เพิ่ม `accountNo` ในรายการซื้อขาย                                                                                                                                                                                                        | แผงรายละเอียดแสดงเลขบัญชี ลูกค้ามีหลายบัญชี จึงต้องมาจากรายการ ไม่ใช่โปรไฟล์                                                                               | FE              |
| 2026-12-14 | เพิ่ม `GET /orders/records` รวมรายการซื้อขาย การจอง และ Offer ในตารางเดียว (BFF รวม เรียง แบ่งหน้า)                                                                                                                                          | แท็บ "ทั้งหมด" ไม่มี endpoint และแท็บโต๊ะต้องเรียกทีละ book (N+1)                                                                                       | FE              |
| 2026-12-14 | `Booking` มี `accountNo` และ `order` (สถานะคำสั่งซื้อ)                                                                                                                                                                                    | ตารางแสดงเลขบัญชีและสถานะดีลโดยไม่ต้องโหลด book                                                                                                    | FE (รอ BE ยืนยัน) |
| 2026-12-14 | กระดิ่งใช้ `/v1/order-activities` แทนการไล่ทุก book                                                                                                                                                                                       | SSE ไม่มีสิ่งที่เกิดก่อนเปิดหน้า                                                                                                                        | FE (รอ BE ยืนยัน) |
| 2026-12-14 | `minTier` บังคับที่ Backend ตอนส่ง Offer (422)                                                                                                                                                                                            | กฎเดียวกับที่ UI ทำสีเทา ต้องไม่พึ่ง FE                                                                                                                | FE (รอ BE ยืนยัน) |
| 2026-12-15 | Event bus และ inbox (dedupe `eventId`, `resource.version`) ของ BFF เป็น in-memory หลัง interface (`src/server/events/`) เก็บย้อน 10 นาที                                                                                                  | instance เดียวพอสำหรับตอนนี้ เมื่อมีหลาย instance เปลี่ยนเป็น Redis pub/sub (Q-OR-16)                                                                   | FE              |
| 2026-12-15 | BFF ตรวจ envelope ของ webhook แบบโครงสร้าง (type, resource) ตอน runtime ส่วน test ตรวจกับ schema เต็ม                                                                                                                                    | ไม่ต้องลาก validator ของ OpenAPI เข้า production                                                                                                 | FE              |
| 2026-12-15 | Upstream `OrderBook` มี `latestOrder` (order ล่าสุดของสินค้า ของทุก IC)                                                                                                                                                                    | BFF คำนวณ `phase` ของรายการ book ในโต๊ะได้โดยไม่ต้องเรียกทีละ book                                                                                  | FE (รอ BE ยืนยัน) |
| 2026-12-15 | `/orders/records` และ `/transactions` ใน BFF อ่านแต่ละแหล่งครบทุกหน้า แล้วกรอง เรียง แบ่งหน้าเอง                                                                                                                                              | `q` ต้องค้นชื่อลูกค้าที่ BFF join เอง และ `sort` ข้ามแหล่ง ถ้าข้อมูลของ IC ใหญ่เกินให้ขอ query รวมจาก BE                                                      | FE              |
| 2026-12-15 | Mock upstream ของ Orders จำลองหลังบ้าน (รับงาน, ตอบผล, ลูกค้ากรอกเอกสาร) ด้วย timer แล้วส่ง webhook เข้า BFF เอง                                                                                                                              | แทน timer 3 ตัวใน `orders-context.tsx` และทดสอบทาง webhook → SSE ได้ครบก่อนมี BE                                                                  | FE              |
| 2026-12-15 | ชื่อกองทุนในแถว Offer ใช้ symbol ไปก่อน                                                                                                                                                                                                   | `/v1/funds` ยังไม่ได้ต่อ (ทำในเฟส Catalog)                                                                                                        | FE              |
| 2026-12-15 | Upstream `OrderBook` มี `confirmed` (ยอดที่ order กลับมา COMPLETED ของทุก IC) และ BFF ส่งเป็น `OrderBookCard.confirmedAmount`                                                                                                               | หน้าจอแสดง "สำเร็จทั้งดีล" แต่ book แบบ QUOTA ไม่ส่ง order ของ IC อื่น จึงรวมจาก `orders` ไม่ได้                                                           | FE (รอ BE ยืนยัน) |
| 2026-12-15 | FE โหมด http ประกอบ `OrderBook` จาก `OrderBookView` ด้วยฟังก์ชันเดียวกับโหมด mock แล้วแทนตัวเลขทั้งดีลด้วย aggregate จาก card                                                                                                                    | หน้าจอไม่ต้องแก้ และมี test เทียบสองโหมดกับทุก book ใน fixture (`order-book.wiring.test.ts`)                                                          | FE              |
| 2026-12-15 | `OrderBookDetail.otherIcs` / `OrderBookView.otherIcs`: booking ของ IC อื่นแบบนับจำนวนและยอด แยกตามสถานะ ไม่มีชื่อหรือ id                                                                                                                     | แถว "ลูกค้าของ IC อื่น N รายการ" กรองตามชิป phase และแสดงจำนวน ยอดรวมเดียว (`otherIcsBooked`) ไม่พอ                                                  | ผู้ใช้             |
| 2026-12-15 | `bookingPhase` ของ BFF: order `SENT` เป็น `PROCESSING` (เดิม `PENDING`)                                                                                                                                                                | ตรงกับหน้าจอ: order ของโควตาไปหลังบ้านแล้วตั้งแต่ส่ง และโต๊ะโควตาไม่มีชิป pending ปุ่มยกเลิกดูจาก `cancellable`                                                | ผู้ใช้             |
| 2026-12-15 | แถว BOOKING / PROPOSAL ของ `/orders/records` มี `productType` และ `fill` ส่วน BOOKING มี `status` ของ booking เอง และ `BookingOrderRef.amount` ใน Upstream                                                                              | บรรทัดใต้ชื่อสินค้าในแท็บโต๊ะแสดง "ประเภท · ยอด/เป้า" และยอดที่ถูกยกเลิกขีดฆ่า โดยไม่ต้องโหลด book ทีละตัว                                                       | FE (รอ BE ยืนยัน) |
| 2026-12-15 | `/orders/records`: `q` จับคู่ทีละแถว (รวมประเภทสินค้าและ `backendRef`), เพิ่ม `productId`, เรียงยอดเป็นบาท                                                                                                                                     | โหมด mock จับคู่ทั้ง book (พิมพ์ชื่อลูกค้าคนหนึ่งได้แถวของลูกค้าคนอื่นใน book เดียวกันด้วย) ซึ่งไม่ควรเป็นพฤติกรรมของ server                                            | FE              |
| 2026-12-15 | "ทั้งหมด" ในโหมด http ค้นด้วย `q` ของ `/orders/records` เหมือนแท็บโต๊ะ (รวมเลขบัญชีและชื่อเต็มของหลักทรัพย์) แต่ไม่ค้นข้อความ "ซื้อ 4,400 หุ้น" ใต้ symbol                                                                                                   | ข้อความนั้นแปลภาษาแล้วที่ FE server ค้นไม่ได้ ใช้ตัวกรองฝั่งซื้อขายแทน test เทียบสองโหมดด้วยกฎของ contract (`order-records.wiring.test.ts`)                    | FE              |
| 2026-12-15 | `?flash=<orderId>` (มาจากกระดิ่ง) ในแท็บโต๊ะโหมด http ไฮไลต์ได้เฉพาะแถวในหน้าที่เปิดอยู่                                                                                                                                                         | server แบ่งหน้าแล้ว FE ไม่รู้ว่าแถวอยู่หน้าไหน จะแก้พร้อมกระดิ่ง (รอบ 4) ด้วยการเปิดจาก `productId` ของ activity                                              | FE              |
| 2026-12-15 | ในโหมดซ่อนชื่อ (privacy) `q` ของ BFF ยังจับคู่ชื่อจริง                                                                                                                                                                                         | server ไม่รู้สถานะซ่อนชื่อของหน้าจอ และชื่อเป็นของ IC เองอยู่แล้ว ไม่ได้เปิดเผยอะไรเพิ่ม                                                                        | FE              |
| 2026-12-15 | FE โหมด http อัปโหลดไฟล์หลักฐานตอนกดยืนยันจอง (ไม่ใช่ตอนแนบ) แถบ progress ตอนแนบยังเป็นตัวจำลอง                                                                                                                                                | ช่องหมายเหตุแก้ได้หลังแนบไฟล์ อัปโหลดตอนยืนยันจึงได้ข้อความล่าสุด และไม่ทิ้ง evidence กำพร้าเมื่อ IC ยกเลิกฟอร์ม                                                    | FE              |
| 2026-12-15 | หลัง mutation FE invalidate query ของสินค้านั้นเองทันที ไม่รอ SSE                                                                                                                                                                            | ผลของการกดเห็นทันที และยังทำงานตอน SSE หลุด (SSE ยังใช้กับสิ่งที่หลังบ้านทำต่อ)                                                                              | FE              |
| 2026-12-15 | `POST /proposals` ที่มี `clientId` ไม่ใช่ลูกค้าของ IC ได้ 403 ทั้งคำขอ (โหมด mock ของ FE ตัดทิ้งเงียบ ๆ)                                                                                                                                           | หน้าจอส่งได้เฉพาะลูกค้าใน roster อยู่แล้ว และ server ไม่ควรรับ id แปลกปลอมแบบเงียบ                                                                       | FE              |
| 2026-12-17 | `OrderActivity.amount` (Upstream, Money, BASKET_FULL) และ `OrderActivityView.amount` / `currency` (BFF)                                                                                                                              | แถว "ครบยอดแล้ว" ในกระดิ่งแสดงยอด ("จองครบ 100,000 USD") ซึ่ง activity เดิมไม่มี                                                                      | FE (รอ BE ยืนยัน) |
| 2026-12-17 | กระดิ่งโหมด http แสดง BASKET_FULL เป็นเหตุการณ์ (วันที่ตะกร้าเต็ม และยังอยู่หลังหลังบ้านรับไปแล้ว) ส่วนโหมด mock เป็นสถานะ (วันนี้ จนกว่าจะถูกรับ)                                                                                                             | activity เป็นเหตุการณ์ตามนิยาม ประวัติไม่ควรหายเอง ตามด้วยแถว "คำสั่งซื้อสำเร็จ" เมื่อหลังบ้านตอบ                                                              | FE              |
| 2026-12-17 | Mock upstream ให้หลังบ้านรับตะกร้าที่ seed เต็มอยู่แล้วเอง (หน่วงเวลาเท่าเดิม) และ seed activity REQUIREMENT_COMPLETED จาก request ที่เสร็จแล้ว                                                                                                        | ให้กระดิ่งโหมด http ตรงกับโหมด mock ที่ store ทำแบบเดียวกันตอนเปิดแอป                                                                                  | FE              |
| 2026-12-17 | ใบคำสั่งซื้อใช้ `OrderView.amount` เป็นยอดรวม รายชื่อลูกค้าในใบเป็นของ IC นี้เท่านั้นในโหมด http                                                                                                                                                     | BFF ไม่ส่ง booking ของ IC อื่น (Q-OR-12) แต่ยอดรวมของคำสั่งซื้อต้องเป็นของทั้งดีล                                                                           | FE              |
| 2026-12-17 | ขั้นต่ำและเป้าหมายบนหน้าจอ (ฟอร์มจอง, แถว "ลงทุนขั้นต่ำ", picker สร้างคำสั่งซื้อ) อ่านจาก `OrderBookCard.minTicket` / `targetAmount` ค่าคงที่ใน catalogue FE เหลือเป็น input ของ mock                                                                     | Backend เป็นเจ้าของตัวเลขที่ใช้ตรวจการจอง ถ้าหน้าจออ่านค่าคงที่ฝั่ง FE จะไม่ตรงกับที่ BFF ใช้ตรวจ                                                                | FE              |
| 2026-12-17 | ในโหมด http ปุ่มจองเปิดได้เมื่อโหลด book แล้วเท่านั้น (`amountCheck` ต้องมี book)                                                                                                                                                                | ไม่มี book ก็ไม่รู้ขั้นต่ำ เพดาน และสถานะเปิดรับ ส่วนโหมด mock มี book ทันทีจึงเหมือนเดิม                                                                       | FE              |
| 2026-12-17 | Thai structured ใช้ `productId` (`thai-<slug>`) เป็น key และ route segment (`/thai-structured/[productId]`) ลิงก์ธีมเดิม redirect                                                                                                          | ธีมเป็นชื่อที่แสดง ไม่ใช่ id ที่ Catalog/Orders contract ใช้                                                                                             | FE              |
| 2026-12-17 | `?flash=` ในโหมด http หาตำแหน่งแถวด้วยการอ่าน `/orders/records` ทีละ 100 แถวตามตัวกรองและการเรียงเดียวกัน แล้วเปิดหน้าที่มีแถวนั้น                                                                                                                   | ไม่ต้องเพิ่ม endpoint เฉพาะ อ่านเฉพาะตอนมาจากกระดิ่ง                                                                                                 | FE              |
| 2026-12-21 | สินค้าที่จองได้ (picker "สร้าง Order", ใบรายการ) โหมด http อ่านจาก endpoint ของ Catalog ตาม desk แล้วแปลงเป็นรูปเดียวกับ fixture picker แสดง "กำลังโหลด…" จนได้รายการ ใบรายการของสินค้าที่ไม่อยู่ใน catalogue แล้วเปิดก่อนแล้วปิดพร้อมแจ้ง (โหมด mock แจ้งตอนคลิก) | ไม่ต้องเพิ่ม endpoint ใหม่ใน Orders และสินค้าที่หลังบ้านเพิ่มจองได้โดย bundle ไม่ต้องรู้จัก ส่วน field ที่ Catalog เขียนต่าง (tenor ฯลฯ) ตาม Decision log ของ Catalog | FE              |
| 2026-12-22 | รัน BFF แบบ instance เดียวไปก่อน event bus และ session store ยังเป็น in-memory ไม่ใส่ Redis ถ้าจะรันมากกว่า 1 instance ต้องเปลี่ยนทั้งสองเป็น Redis ก่อน (`src/server/events/bus.ts`, `src/server/bff/session.ts`)                                    | ระบบครบด้วย instance เดียว และมี poll 60 วิเป็นทางสำรอง Q-OR-16 ยังรอ DevOps ยืนยัน                                                                   | ผู้ใช้             |

## Changelog

| Version | วันที่        | เปลี่ยนอะไร                                                                                                                                                                                                                         | Breaking?                                                                            |
| ------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| 0.1.0   | 2026-12-14 | Draft แรก                                                                                                                                                                                                                         | –                                                                                    |
| 0.2.0   | 2026-12-14 | ตรวจครบทุกหน้า: `/orders/records`, `/proposals` (GET), `/order-activities`, `Booking.accountNo`/`order`, `couponPct`/`minTier`, 415 / 422, `resync`                                                                                 | ไม่ (เพิ่มอย่างเดียว ยกเว้น `Booking.accountNo` เป็น required)                              |
| 0.3.0   | 2026-12-15 | Upstream `OrderBook.latestOrder` (optional, nullable)                                                                                                                                                                             | ไม่ (เพิ่มอย่างเดียว)                                                                     |
| 0.4.0   | 2026-12-15 | Upstream `OrderBook.confirmed` (optional) · BFF `OrderBookCard.confirmedAmount`                                                                                                                                                   | ไม่ (Upstream เพิ่ม optional · BFF field ใหม่ใช้โดย FE เท่านั้น)                             |
| 0.5.0   | 2026-12-15 | `otherIcs` (Upstream `OrderBookDetail`, BFF `OrderBookView`) · `BookingOrderRef.amount` · BFF `bookingPhase` SENT → PROCESSING · แถว records มี `status` / `productType` / `fill` · records `productId`, `q` กว้างขึ้น, เรียงยอดเป็นบาท | BFF: `phase` ของ booking ที่ order ยัง SENT เปลี่ยนค่า (ผู้ใช้มีแค่ FE) · Upstream: เพิ่มอย่างเดียว |
| 0.6.0   | 2026-12-17 | Upstream `OrderActivity.amount` (optional, BASKET_FULL) · BFF `OrderActivityView.amount` / `currency`                                                                                                                             | ไม่ (Upstream เพิ่ม optional · BFF field ใหม่ใช้โดย FE เท่านั้น)                             |
| 0.6.1   | 2026-12-17 | ทุก field, parameter และ response header มี `description` ภาษาอังกฤษ + ภาษาไทย (conventions §2) เปลี่ยนเฉพาะคำอธิบาย                                                                                                                    | ไม่                                                                                   |

## Sign-off (Upstream contract + Webhooks)

| บทบาท       | ชื่อ  | วันที่ | Version ที่ตกลง |
| ----------- | --- | --- | ------------- |
| FE Lead     |     |     |               |
| BE Lead     |     |     |               |
| IT Security |     |     |               |
