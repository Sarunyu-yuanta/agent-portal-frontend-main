# API Contract — Clients

## ข้อมูลเอกสาร

| หัวข้อ             | ค่า                                                                                                                                             |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Domain           | Clients (ลูกค้า, KYC, พอร์ต, Call log)                                                                                                            |
| Status           | Draft                                                                                                                                          |
| Upstream version | 0.4.0                                                                                                                                          |
| BFF version      | 0.4.0                                                                                                                                          |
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
| GET    | `/api/v1/clients`                                   | Client Hub, การ์ด Command Center, ตัวเลือกลูกค้า | `/v1/clients?include=allocation,contact` (ทุกหน้า → ทั้ง book, `kycNextReviewDue` มากับแต่ละแถว)                     | `clientsEndpoint`                                                             |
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

| วันที่        | การตัดสินใจ                                                                                                                                                                              | เหตุผล                                                                                                                                                 | ผู้ตัดสินใจ                               |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| 2026-12-14 | Upstream ส่ง holdings เป็น list แบน แล้วให้ BFF จัดกลุ่มตามบัญชี/สินค้า                                                                                                                           | endpoint เดียวใช้ได้ทั้งสอง view                                                                                                                           | FE                                    |
| 2026-12-14 | `GET /v1/clients` รองรับ `include=allocation`                                                                                                                                           | ตาราง Client Hub ต้องใช้ allocation ทุกคน ถ้าไม่มีจะเป็น N+1                                                                                                 | FE (รอ BE ยืนยัน)                       |
| 2026-12-14 | KYC ส่งเป็นวันที่ (`nextReviewDue`) ไม่ส่งจำนวนวัน                                                                                                                                             | จำนวนวันเปลี่ยนทุกวัน และขึ้นกับ timezone                                                                                                                     | FE                                    |
| 2026-12-14 | Upstream เงินเป็น `Money` (decimal string) ส่วน BFF เป็น number `…Thb`                                                                                                                     | ความแม่นยำข้ามระบบ / ใช้ง่ายบนจอ                                                                                                                          | FE                                    |
| 2026-12-14 | `GET /api/v1/clients` ส่งทั้ง book ไม่แบ่งหน้า                                                                                                                                               | Client Hub เรียง 14 คอลัมน์ (รวมแต่ละ asset class) แท็บ Product และการ์ดสรุปรวมยอดทุกลูกค้า ตัวเลือกลูกค้าของ Robo/Definit นับจากทั้ง book                             | FE (รอ BE ยืนยันขนาด book — Q-CL-13)    |
| 2026-12-14 | เพิ่ม asset class `GLOBAL_BOND`                                                                                                                                                          | คอลัมน์ Foreign Bond ใน Client Hub แยกจาก FIXED_INCOME                                                                                                  | FE (รอ BE — Q-CL-07)                  |
| 2026-12-14 | Call log ใช้ `CallLog` เดียวกันทุก endpoint (`callId`)                                                                                                                                     | เดิม BFF ใช้ `id` ที่หน้าลูกค้า แต่ `callId` ที่ Command Center                                                                                                 | FE                                    |
| 2026-12-14 | ข้อมูลติดต่อย้ายจาก `overview.contact` ไปอยู่ใน `ClientListItem`                                                                                                                              | แผ่นติดต่อในปฏิทินและแถวคำสั่งซื้อต้องใช้จากรายชื่อ ไม่ต้องเรียกทีละคน                                                                                                 | FE                                    |
| 2026-12-18 | `ClientKycView.kyc` ไม่บังคับ: ลูกค้าที่ยังไม่มี KYC record (upstream `/kyc` ตอบ 404) ได้ 200 ที่ไม่มี `kyc` และ `forms` ว่าง                                                                          | ลูกค้าใหม่ก่อนทำ KYC ครั้งแรกยังต้องเปิดแท็บ KYC ได้ (หน้าจอแสดง "ไม่มีข้อมูล") ส่วน 404/403 ของ `/v1/clients/{id}` และ `/profile` ยังเป็นของทั้ง call                     | FE (รอ BE ยืนยันว่า `/kyc` ตอบ 404 กรณีนี้) |
| 2026-12-18 | แท็บ KYC โหมด http ใช้ risk profile ของ `/v1/clients/{id}` (bucket เดียวกับรายชื่อลูกค้า) ไม่ใช่ป้ายใน profile                                                                                    | fixture สองไฟล์ไม่ตรงกัน 3 ราย (110003, 110005, 110006) ต้องมีแหล่งเดียว ลูกค้าที่ไม่มี KYC record จะไม่มี risk profile                                              | FE                                    |
| 2026-12-18 | อายุคำนวณจาก `birthDate` ตามวันที่วันนี้ (Asia/Bangkok)                                                                                                                                       | ตาม contract (หน้าจอคำนวณเอง) fixture พิมพ์อายุไว้ จึงต่างจากโหมด mock ได้ ±1 ปี                                                                               | FE                                    |
| 2026-12-18 | ฟอร์ม `EXPIRED` แสดงโดยไม่มีไอคอนสถานะ และ `updatedAt` ที่ไม่มีแสดงเป็น "—"                                                                                                                    | การ์ด Important Forms ยังไม่มีสถานะ "หมดอายุ" ห้ามแต่งสถานะเอง                                                                                               | FE (รอ UX)                            |
| 2026-12-18 | FE อ่าน call log ทุกหน้า (`limit=200` วน `nextCursor`) และ poll ทุก 60 วิ                                                                                                                   | แท็บ Call Log และตัวเลือกหลักฐานในฟอร์มจองแสดงทุกสาย tier Poll 1–5 นาที                                                                                      | FE                                    |
| 2026-12-20 | `ClientOverview.unavailable` ระบุชื่อส่วนได้ 6 ค่า (`contact`, `kyc`, `portfolio`, `allocation`, `topHoldings`, `recentActivity`) และ `/kyc` 404 ไม่นับเป็น error                               | หน้าจอต้องรู้ว่าการ์ดไหนต้องแสดง ErrorState; เฉพาะ `/v1/clients/{id}` ที่ทำให้ทั้ง call ล้ม                                                                        | FE                                    |
| 2026-12-20 | Overview โหมด http ใช้ allocation ของลูกค้า (`/allocation` ชุดเดียวกับ Client Hub)                                                                                                           | fixture มีสองชุด (`allocationSlices` มีแค่ 110001, `allocationData` คนละชุดและเป็นป้ายอังกฤษ) ต้องมีแหล่งเดียว                                                    | FE                                    |
| 2026-12-20 | Top Holdings เรียงมูลค่ามากสุดก่อน (สูงสุด 10) และ "% ของพอร์ต" = มูลค่า ÷ AUM ของลูกค้า (BFF คำนวณ)                                                                                               | ตามนิยาม "largest positions" ใน contract; fixture เรียงตามใจและบางคนคิด % จากผลรวม 5 รายการ                                                              | FE                                    |
| 2026-12-20 | สีจุดของ Recent Activity มาจาก `type` (ตารางคงที่ฝั่ง FE) และเรียงใหม่สุดก่อน                                                                                                                    | upstream ไม่ส่งสี fixture เลือกสีรายรายการ ไม่สอดคล้องกับชนิด                                                                                                  | FE (รอ UX ยืนยันสีต่อชนิด)                 |
| 2026-12-20 | FE poll Overview ทุก 5 นาที                                                                                                                                                              | Recent Activity เป็น tier Poll 1–5 นาที ส่วนอื่นรายวัน ใช้ขอบบนของ tier เพราะเป็น aggregate 7 call                                                            | FE                                    |
| 2026-12-21 | Assets / แผงลูกค้า Client Hub / Drawer สินค้า โหมด http ใช้ `/holdings` ของลูกค้าเป็นแหล่งเดียว (บัญชี สินค้า holdings และ product holdings ทั้ง book)                                                 | fixture ใช้บัญชีและ holdings ชุดเดียวกันทุกคน ไม่ตรงกับ Top Holdings ของ Overview และไม่ตรงกับ `PRODUCT_SUB_DATA`; โหมด mock ยังแสดง fixture เดิม                  | FE + BE                               |
| 2026-12-21 | แถบ allocation ของ Assets คำนวณจากมูลค่า holdings ต่อประเภทสินทรัพย์ (FE) ไม่ใช้ `/allocation`                                                                                                 | ให้แถบตรงกับรายการที่อยู่ข้างล่างเสมอ (ผลรวม = 100%)                                                                                                          | FE                                    |
| 2026-12-21 | มุมมอง "ตามสินค้า" ไม่แสดงตัวเลขเปลี่ยนแปลงต่อกลุ่ม                                                                                                                                              | upstream ไม่มีข้อมูลนี้ต่อประเภทสินทรัพย์ (Q-CL-18); โหมด mock เป็นค่าคงที่ "+1,234.00" ที่ไม่ได้มาจากข้อมูล                                                              | BE + BA/PO                            |
| 2026-12-21 | เวลา "อัปเดตล่าสุด" ของ Assets มาจาก `summary.asOf`; ของ product holdings มาจาก `asOf` ของหน้าแรกจาก upstream (BFF ไม่สร้างเวลาเอง ยกเว้น upstream ไม่ส่ง)                                      | เวลาต้องเป็นของข้อมูล ไม่ใช่เวลาที่เปิดหน้า                                                                                                                     | FE                                    |
| 2026-12-21 | Drawer สินค้าแสดงผู้ถือของแต่ละสินค้าจาก `holders` (ชื่อจาก `/clients`) แทน "N คนแรกของประเภท"                                                                                                   | fixture ไม่มีผู้ถือต่อสินค้า หน้าจอจึงตัดรายชื่อของทั้งประเภทมาแสดง                                                                                                  | FE                                    |
| 2026-12-21 | Mock upstream: เลขบัญชีย่อย = รหัสลูกค้า + เลขท้ายต่อประเภทบัญชี (21–27), ราคา/NAV/อัตราแลกเปลี่ยนเป็นค่าสมมติคงที่                                                                                      | ให้จำนวนหน่วย ต้นทุน และกำไรขาดทุนในรายการ holdings สมเหตุสมผล; ไม่ใช่ข้อมูลจริง                                                                                 | FE (mock เท่านั้น)                       |
| 2026-12-21 | การแจ้งเตือน KYC ทุกที่ (กระดิ่ง, คิวและปฏิทินของ Dashboard, Calendar, การ์ด "KYC ครบกำหนด" ของ Client 360, pill บนแถบหัวโปรไฟล์และแผงลูกค้า) อ่าน `kycNextReviewDue` ของ `/clients`                   | ได้ทั้ง book ในการเรียกเดียว ไม่ต้องเรียก `/kyc` ทีละคน; แท็บ KYC ยังใช้ `kyc.nextReviewDue` ของ `/kyc` (ข้อมูลชุดเดียวกัน); ครบกำหนดเกิน 365 วันไม่มี countdown (Q-CL-20) | FE                                    |
| 2026-12-21 | ข้อมูลติดต่อ (pill บนแถบหัว, `HolderContact` ของ KYC alert / Reminders / Risk alert / Call log) อ่านจาก `/clients` (`accountNo`, `phone`, `email`, `lineId`) ไม่ใช่ `/kyc`                     | ตาม requirement "ไม่ต้องเรียกโปรไฟล์ทีละคน"; โทรศัพท์ E.164 แปลงเป็นรูปแบบที่แสดง; ไม่มีทั้งบัญชีและช่องทางใด = ไม่มีข้อมูลติดต่อ                                             | FE                                    |
| 2026-12-21 | เลขบัญชีและชื่อภาษาไทยของลูกค้าบนหน้าจอ Orders (`useAccountIdentity`) โหมด http มาจาก `/clients` (`accountNo`, `nameTh` ถ้าไม่มีใช้ `name`) ลูกค้าของ desk อื่นที่อยู่ในตะกร้าเดียวกันไม่อยู่ในรายการจึงแสดง "—" | เดิมอ่าน `client-profiles` ทั้งสองโหมด; แถวที่แสดงลูกค้าของ desk อื่นมี `clientName` ของตัวเองจาก BFF                                                             | FE                                    |
| 2026-12-22 | ฟอร์ม `EXPIRED` บนการ์ด Important Forms แสดงแบบ "ยังไม่ทำ" (ไอคอนเตือน + ปุ่มทำต่อ)                                                                                                            | IC ต้องให้ลูกค้าทำฟอร์มใหม่เหมือนกัน (Q-CL-16)                                                                                                                | ผู้ใช้                                   |
| 2026-12-22 | สีจุดของ Recent Activity เป็นของ FE (`ACTIVITY_DOT`) ไม่อยู่ใน contract                                                                                                                      | สีเป็นเรื่องการแสดงผล (Q-CL-17)                                                                                                                           | ผู้ใช้                                   |
| 2026-12-22 | เลขบัญชีย่อยในแท็บ Assets และแผงลูกค้า: Backend ส่งเลขเต็ม FE ปิดตอนแสดงเป็น 2 ตัวแรก + `***` + 3 ตัวท้าย (`11***122`) แบบเดียวกับ fixture                                                            | เลขเต็มยังใช้อ้างอิงใน order ได้ รูปแบบที่แน่นอนให้ Compliance ยืนยัน (Q-CL-19)                                                                                    | ผู้ใช้                                   |
| 2026-12-22 | Upstream `ClientSummary.kycNextReviewDue` (required, null ได้) วันครบกำหนดของทุกคน `/api/v1/clients` ไม่เรียก `/v1/kyc-reviews/due` อีก pill บนแถบหัวแสดงทุกคนแม้ครบกำหนดเกิน 365 วัน             | เดิมไม่มีวันที่ของคนที่เกิน 365 วัน (Q-CL-20)                                                                                                                   | ผู้ใช้                                   |

## Changelog

| Version | วันที่        | เปลี่ยนอะไร                                                                                                            | Breaking?                                                                                     |
| ------- | ---------- | -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| 0.1.0   | 2026-12-14 | Draft แรก                                                                                                            | –                                                                                             |
| 0.2.0   | 2026-12-14 | ทั้ง book ใน `/clients`, `include=contact`, `GLOBAL_BOND`, `/activities` + `recentActivity`, call log ใช้ `callId`      | **ใช่** (BFF: `contact` ย้าย, call log `id` → `callId`, `/clients` ไม่มี `limit`/`cursor`/`sort`) |
| 0.2.1   | 2026-12-17 | ทุก field, parameter และ response header มี `description` ภาษาอังกฤษ + ภาษาไทย (conventions §2) เปลี่ยนเฉพาะคำอธิบาย       | ไม่                                                                                            |
| 0.3.0   | 2026-12-18 | `ClientKycView.kyc` ไม่บังคับ (ไม่มี KYC record → ไม่ส่ง `kyc`, `forms` ว่าง); upstream `/kyc` อธิบาย 404 กรณียังไม่มี KYC record | **ใช่** (BFF: `kyc` อาจไม่มี)                                                                    |
| 0.3.1   | 2026-12-20 | อธิบายค่าที่เป็นไปได้ของ `ClientOverview.unavailable` (คำอธิบายอย่างเดียว)                                                    | ไม่                                                                                            |
| 0.4.0   | 2026-12-22 | Upstream `ClientSummary.kycNextReviewDue` (required, nullable) · คำอธิบาย BFF `ClientListItem.kycNextReviewDue`       | Upstream: field ใหม่แบบ required (Backend ยังไม่ได้เริ่ม) · BFF: ไม่ (ค่าเดิม ครอบคลุมกว้างขึ้น)           |

## Sign-off (Upstream contract)

| บทบาท   | ชื่อ  | วันที่ | Version ที่ตกลง |
| ------- | --- | --- | ------------- |
| FE Lead |     |     |               |
| BE Lead |     |     |               |
