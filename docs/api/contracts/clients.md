# API Contract — Clients

## ข้อมูลเอกสาร

| หัวข้อ             | ค่า                                                                                                                                             |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Domain           | Clients (ลูกค้า, KYC, พอร์ต, Call log)                                                                                                            |
| Status           | Draft                                                                                                                                          |
| Upstream version | 0.1.0                                                                                                                                          |
| BFF version      | 0.1.0                                                                                                                                          |
| Requirement      | [requirements/clients.md](../requirements/clients.md)                                                                                          |
| Swagger UI       | `/api-docs` → "Upstream API" tag **Clients**, **KYC**, **Portfolio**, **Call logs** · "BFF API" tag **Clients**                                |
| OpenAPI (ไฟล์)    | `docs/api/openapi/upstream/paths/clients.yaml` · `upstream/components/clients.yaml` · `bff/paths/clients.yaml` · `bff/components/schemas.yaml` |
| Base URL         | Dev: _รอ BE_ · UAT: _รอ BE_ · Prod: _รอ BE_                                                                                                    |

## Upstream endpoints (Backend implement)

ทุก endpoint ใช้ Bearer token และกรองตาม IC ใน token

| Method | Path                                       | Summary                                               | Tier         | Requirement | Status |
| ------ | ------------------------------------------ | ----------------------------------------------------- | ------------ | ----------- | ------ |
| GET    | `/v1/clients?include=allocation,contact`   | รายชื่อลูกค้าของ IC (BFF อ่านทุกหน้า) + เลขบัญชีหลักและข้อมูลติดต่อ | Daily        | O-CL-01     | Draft  |
| GET    | `/v1/clients/{clientId}`                   | ลูกค้ารายคน                                             | Daily        | O-CL-02     | Draft  |
| GET    | `/v1/clients/{clientId}/profile`           | โปรไฟล์ + ข้อมูลติดต่อ                                     | On page open | O-CL-03     | Draft  |
| GET    | `/v1/clients/{clientId}/kyc`               | KYC + เอกสารสำคัญ                                      | Daily        | O-CL-04     | Draft  |
| GET    | `/v1/kyc-reviews/due?dueWithinDays=30`     | KYC ครบกำหนดทั้ง book                                   | Daily        | O-CL-05     | Draft  |
| GET    | `/v1/clients/{clientId}/portfolio-summary` | มูลค่าสุทธิ เงินสด วงเงิน หนี้สินรวม                           | Daily        | O-CL-06     | Draft  |
| GET    | `/v1/clients/{clientId}/allocation`        | สัดส่วนตามประเภทสินทรัพย์                                  | Daily        | O-CL-07     | Draft  |
| GET    | `/v1/clients/{clientId}/accounts`          | บัญชีย่อย                                                | Daily        | O-CL-08     | Draft  |
| GET    | `/v1/clients/{clientId}/holdings`          | positions (กรอง `accountNo`, `assetClass`)            | Daily        | O-CL-09     | Draft  |
| GET    | `/v1/clients/{clientId}/liabilities`       | หนี้สินแยกหมวด                                           | Daily        | O-CL-10     | Draft  |
| GET    | `/v1/product-holdings?assetClass=`         | สินค้าที่ถือทั้ง book + ผู้ถือ                                  | Daily        | O-CL-11     | Draft  |
| GET    | `/v1/clients/{clientId}/activities?limit=` | กิจกรรมล่าสุด (Recent Activity)                          | Poll 1–5 นาที | O-CL-13     | Draft  |
| GET    | `/v1/clients/{clientId}/call-logs`         | ประวัติโทร                                              | Poll 1–5 นาที | O-CL-12     | Draft  |

## BFF endpoints (FE implement)

| Method | Path                                                | ใช้ที่หน้าจอ                                    | Upstream ที่เรียก                                                                                                 | แทนที่ mock (`src/features/clients/api/clients.api.ts`)                         |
| ------ | --------------------------------------------------- | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| GET    | `/api/v1/clients`                                   | Client Hub, การ์ด Command Center, ตัวเลือกลูกค้า | `/v1/clients?include=allocation,contact` (ทุกหน้า → ทั้ง book) + `/v1/kyc-reviews/due`                             | `clientsEndpoint`                                                             |
| GET    | `/api/v1/clients/{id}/overview`                     | Full Profile: แถบหัว + Overview              | `/v1/clients/{id}`, `/profile`, `/kyc`, `/portfolio-summary`, `/allocation`, `/activities`, `/holdings` (ขนาน) | `clientDetailsEndpoint` (บางส่วน)                                              |
| GET    | `/api/v1/clients/{id}/kyc`                          | แท็บ KYC                                     | `/profile` + `/kyc` + `/v1/clients/{id}`                                                                       | `clientProfileEndpoint`, `accountIdentitiesEndpoint`                          |
| GET    | `/api/v1/clients/{id}/assets?view=account\|product` | แท็บ Assets, แผงลูกค้าใน Client Hub            | `/portfolio-summary`, `/liabilities`, `/accounts`, `/holdings`                                                 | `clientAssetAccountsEndpoint`, `holdingDetailEndpoint`, `liabilitiesEndpoint` |
| GET    | `/api/v1/clients/{id}/call-logs`                    | แท็บ Call Log, dialog                        | `/call-logs`                                                                                                   | `clientCallLogsEndpoint`                                                      |
| GET    | `/api/v1/kyc-alerts?dueWithinDays=30`               | กระดิ่ง, การ์ด KYC                             | `/v1/kyc-reviews/due` + ชื่อลูกค้า                                                                                 | `kycRecordsEndpoint`                                                          |
| GET    | `/api/v1/product-holdings?assetClass=`              | แท็บ Product + drawer                        | `/v1/product-holdings` + ชื่อลูกค้า                                                                                | `assetClassProductsEndpoint`                                                  |

## Error codes เฉพาะ domain

| code                   | status | เมื่อไร                  | หน้าจอทำอะไร                                                                       |
| ---------------------- | ------ | ---------------------- | --------------------------------------------------------------------------------- |
| `CLIENT_NOT_FOUND`     | 404    | รหัสลูกค้าไม่มีอยู่           | หน้า not-found ของ `/client/[id]`                                                  |
| `CLIENT_NOT_IN_BOOK`   | 403    | ลูกค้าไม่อยู่ใน book ของ IC | หน้า not-found เหมือนกัน (ไม่บอกว่ามีลูกค้าคนนี้)                                           |
| `UPSTREAM_UNAVAILABLE` | 503    | ระบบพอร์ต/KYC ล่ม        | endpoint aggregate จะใส่ section ลง `unavailable` แล้วหน้าจอแสดง ErrorState เฉพาะส่วน |

## Flow สำคัญ

### Full Profile → Overview (aggregate + partial failure)

```mermaid
sequenceDiagram
  participant FE as Portal (browser)
  participant BFF
  participant BE as Backend
  FE->>BFF: GET /api/v1/clients/110001/overview
  par
    BFF->>BE: GET /v1/clients/110001
    BFF->>BE: GET /v1/clients/110001/profile
    BFF->>BE: GET /v1/clients/110001/kyc
    BFF->>BE: GET /v1/clients/110001/portfolio-summary
    BFF->>BE: GET /v1/clients/110001/holdings
    BFF->>BE: GET /v1/clients/110001/activities?limit=20
  end
  BE-->>BFF: 200 ×5, holdings 503
  BFF-->>FE: 200 { client, kyc, portfolio, recentActivity, unavailable: ["topHoldings"] }
```

## Decision log

| วันที่        | การตัดสินใจ                                                          | เหตุผล                                                                                                                     | ผู้ตัดสินใจ                            |
| ---------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| 2026-12-14 | Upstream ส่ง holdings เป็น list แบน แล้วให้ BFF จัดกลุ่มตามบัญชี/สินค้า       | endpoint เดียวใช้ได้ทั้งสอง view                                                                                               | FE                                 |
| 2026-12-14 | `GET /v1/clients` รองรับ `include=allocation`                       | ตาราง Client Hub ต้องใช้ allocation ทุกคน ถ้าไม่มีจะเป็น N+1                                                                     | FE (รอ BE ยืนยัน)                    |
| 2026-12-14 | KYC ส่งเป็นวันที่ (`nextReviewDue`) ไม่ส่งจำนวนวัน                         | จำนวนวันเปลี่ยนทุกวัน และขึ้นกับ timezone                                                                                         | FE                                 |
| 2026-12-14 | Upstream เงินเป็น `Money` (decimal string) ส่วน BFF เป็น number `…Thb` | ความแม่นยำข้ามระบบ / ใช้ง่ายบนจอ                                                                                              | FE                                 |
| 2026-12-14 | `GET /api/v1/clients` ส่งทั้ง book ไม่แบ่งหน้า                           | Client Hub เรียง 14 คอลัมน์ (รวมแต่ละ asset class) แท็บ Product และการ์ดสรุปรวมยอดทุกลูกค้า ตัวเลือกลูกค้าของ Robo/Definit นับจากทั้ง book | FE (รอ BE ยืนยันขนาด book — Q-CL-13) |
| 2026-12-14 | เพิ่ม asset class `GLOBAL_BOND`                                      | คอลัมน์ Foreign Bond ใน Client Hub แยกจาก FIXED_INCOME                                                                      | FE (รอ BE — Q-CL-07)               |
| 2026-12-14 | Call log ใช้ `CallLog` เดียวกันทุก endpoint (`callId`)                 | เดิม BFF ใช้ `id` ที่หน้าลูกค้า แต่ `callId` ที่ Command Center                                                                     | FE                                 |
| 2026-12-14 | ข้อมูลติดต่อย้ายจาก `overview.contact` ไปอยู่ใน `ClientListItem`          | แผ่นติดต่อในปฏิทินและแถวคำสั่งซื้อต้องใช้จากรายชื่อ ไม่ต้องเรียกทีละคน                                                                     | FE                                 |

## Changelog

| Version | วันที่        | เปลี่ยนอะไร                                                                                                       | Breaking?                                                                                     |
| ------- | ---------- | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| 0.1.0   | 2026-12-14 | Draft แรก                                                                                                       | –                                                                                             |
| 0.2.0   | 2026-12-14 | ทั้ง book ใน `/clients`, `include=contact`, `GLOBAL_BOND`, `/activities` + `recentActivity`, call log ใช้ `callId` | **ใช่** (BFF: `contact` ย้าย, call log `id` → `callId`, `/clients` ไม่มี `limit`/`cursor`/`sort`) |

## Sign-off (Upstream contract)

| บทบาท   | ชื่อ  | วันที่ | Version ที่ตกลง |
| ------- | --- | --- | ------------- |
| FE Lead |     |     |               |
| BE Lead |     |     |               |
