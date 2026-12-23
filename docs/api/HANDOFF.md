# Handoff — API Requirement + Contract (สถานะ ณ 2026-12-14)

ไฟล์นี้ใช้ส่งต่องานให้ Claude session ใหม่ (หรือเครื่องอื่น) อ่านไฟล์นี้ก่อน แล้วค่อยเริ่มงาน

## Prompt สำหรับ session ใหม่

```
อ่าน docs/api/HANDOFF.md, docs/api/README.md และ docs/api/conventions.md ก่อน
แล้วทำต่อจากหัวข้อ "งานที่เหลือ" ข้อ <ใส่เลขข้อ> ตอบเป็นภาษาไทย ใช้ศัพท์เทคนิคภาษาอังกฤษ
(งาน Mock Backend: ข้อ 24 = ขั้น 3, ข้อ 25 = ขั้น 4 ดู §3.6 "แผนขั้น 3–4")
ทำตาม "กติกาที่ต้องยึด" ในไฟล์นี้ทุกข้อ
```

## 1. ทำอะไรไปแล้ว

**เป้าหมาย:** ทีม FE เขียน API Requirement, API Contract และ BFF ส่วน Backend เป็นเจ้าของ DB
**การเข้าสู่ระบบใช้ระบบกลางของ Dev** (2026-12-23) ไม่อยู่ใน spec เหลือแค่ `GET /v1/me` ดู `contracts/auth-session.md`
เอกสารอยู่ใน git ที่เดียว (ไม่ยกขึ้น Confluence) และมี Swagger UI ให้ดู

| ส่วน                                                                            | อยู่ที่                                                                                          |
| ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| Requirement รายโดเมน (ภาษาไทย)                                                 | `docs/api/requirements/*.md`                                                                 |
| Contract รายโดเมน (ภาษาไทย)                                                    | `docs/api/contracts/*.md`                                                                    |
| OpenAPI 3.1 (ภาษาอังกฤษ) — **single source of truth**                           | `docs/api/openapi/{upstream,bff,common}/`                                                    |
| Bundle ที่ generate (ห้ามแก้มือ)                                                    | `docs/api/dist/{upstream,bff}.yaml`                                                          |
| กติการ่วม (money, paging, error, webhook §12, SSE §13, upload §14, download §15) | `docs/api/conventions.md`                                                                    |
| Template                                                                       | `docs/api/templates/`                                                                        |
| Swagger UI                                                                     | `/api-docs` (เปิดเฉพาะเมื่อ `API_DOCS_ENABLED=true`) — `src/app/api-docs/`, `src/lib/api-docs/` |
| กฎ lint                                                                        | `redocly.yaml`                                                                               |

**Domain ที่มี draft ครบแล้ว (สถานะ Draft ทุกตัว):**
Auth/Session (`/v1/me` เท่านั้น), Clients, Orders (รวม webhook + SSE), Product Catalog, Insights, Notes/Reminders/Calendar, Command Center
และ Documents (ดาวน์โหลด PDF ผ่าน `DocumentRef`)

**ขนาดตอนนี้:**

- Upstream มี 85 operations (รวม webhook 6 ตัว)
- BFF มี 70 operations
- (2026-12-23 เอา Auth ออก: Upstream −5 `/v1/auth/*`, BFF −5 `/session`, `/session/me`, password reset)
- ทุก operation มีตัวอย่าง JSON

**รอบล่าสุด:** ไล่ตรวจทุกหน้าและ sub page เทียบกับ UI จริง แล้วปิดช่องโหว่ทั้งหมด ดู changelog 0.2.0 ใน
`contracts/{orders,clients,product-catalog,notes-calendar}.md`

**ตรวจผ่านทุกข้อ:**

- `npm run api:lint`
- `npm run api:bundle`
- เช็คตัวอย่างครบ (ภาคผนวก A)
- Swagger UI ไม่มี error
- `npm run format:check`
- `npm run check` (29 tests)

## 2. สถานะ commit

งานทั้งหมดอยู่บน branch `feat/bff` และ **merge เข้า `main` แล้ว (fast-forward, 2026-12-22) push ทั้งสอง branch แล้ว**
ล่าสุด (2026-12-23): เอา Auth ออกจาก Swagger (ใช้ระบบกลางของ Dev) และข้อความใน Swagger ไม่อ้างเอกสารใน repo
ก่อนหน้า: `87422d7` Swagger บน production build · `970d4d5` ปิดคำถาม UX 7 ข้อ

- Vercel production: `API_DOCS_ENABLED=true` (เปิด `/api-docs`) ตั้งแต่ 2026-12-22
- commit ใหม่หลังจากนี้ทำบน branch แล้วค่อย merge เข้า `main` ตามที่ผู้ใช้สั่ง

## 3. งานที่เหลือ

### 3.1 งานเก็บเล็กเก็บน้อย (ทำได้ทันที)

1. ✅ (2026-12-22) **Push** และ merge เข้า `main` แล้ว — ครั้งต่อไปถามผู้ใช้ก่อนทุกครั้ง
2. ✅ (2026-12-15) **Sync `docs/api-by-page.md`** กับ endpoint ที่เพิ่มในรอบตรวจ: เติมความต้องการในหน้าที่เกี่ยวข้อง
   และเพิ่ม "ภาคผนวก: หน้า → endpoint ใน contract" ท้ายไฟล์ (ครบ BFF ทุก operation ตอนนั้น) ถ้าเพิ่ม endpoint ต้องเพิ่มในตารางนั้นด้วย
   รายการที่ sync ในรอบนี้:
   - BFF: `/orders/records`, `GET /proposals`, `/order-activities`, `/catalog/fixed-income-issuers`
   - Upstream: `/v1/order-activities`, `/v1/clients/{id}/activities`, `/v1/fixed-income-issuers`
   - `include=contact` ของ `/v1/clients`
3. เปลี่ยน Status ในตาราง domain ของ `README.md` จาก Draft เป็น In Review เมื่อเริ่ม review

### 3.2 กระบวนการกับ Backend (ยังไม่เริ่ม)

ทำตามหัวข้อ "แจ้งคนตอบคำถาม" ใน `README.md`

4. ~~**เอาขึ้น Confluence:** 1 หน้าต่อ requirement และ 1 หน้าต่อ contract แล้วลิงก์ไป Swagger UI
   ห้าม copy schema ไปเป็นตาราง~~ — ไม่ทำ (ผู้ใช้สั่ง 2026-12-22)
5. ~~**เปิด Jira ticket ทีละคำถาม** (label `api-open-question`) แล้วใส่ผู้ตอบและกำหนดตอบ~~ — ไม่ทำ (ผู้ใช้สั่ง 2026-12-22)
   คำถามที่ยัง Open แยกตามโดเมน:

   | โดเมน           | จำนวนคำถาม                                       |
   | --------------- | ------------------------------------------------ |
   | Auth            | 5 (Q-AU-01, 04, 06, 07, 08 — ถามระบบกลางของ Dev) |
   | Clients         | 20                                               |
   | Command Center  | 8                                                |
   | Insights        | 10                                               |
   | Notes/Calendar  | 11                                               |
   | Orders          | 21                                               |
   | Product Catalog | 18                                               |

6. ~~แจ้ง Backend เรื่อง breaking change ของรอบ 0.2.0~~ — ไม่ต้องทำ (2026-12-21): Backend ยังไม่ได้อ่านร่างแรก จึงไม่มีใครเขียนตาม 0.1.0
   ให้ Backend เริ่มจาก contract ฉบับปัจจุบัน คอลัมน์ "Breaking?" ใน Changelog ก่อนส่งให้ Backend ครั้งแรกจึงเป็นประวัติภายในเท่านั้น
7. **ประชุม review → sign-off** (ตาราง Sign-off ท้ายทุกไฟล์) เมื่อได้คำตอบให้แก้ OpenAPI ตามคำตอบ แล้วขึ้น changelog

### 3.3 Domain ที่ผู้ใช้สั่งว่า "ยังไม่ต้องทำ"

8. Compliance, Pipeline, Promotion/Events: รอผู้ใช้สั่ง
9. Performance, IC Learning, Team Head: เป็นหน้า Coming soon
10. AI Insights, Next Best Actions: ไม่มีทางเข้าจาก UI

ถ้าจะทำ ให้ใช้ขั้นตอน "เริ่ม domain ใหม่" ใน `README.md`

### 3.4 Implementation

**เฟส A ✅ (2026-12-15):** ข้อ 11–13 ครบ ข้อ 14 ต่อแล้วเฉพาะ Session + Clients
(`signIn`/`signOut`/`requestPasswordReset`/`resetPassword`, `currentIcEndpoint`, `clientsEndpoint`)
โครงสร้าง วิธีเพิ่ม endpoint และ env อยู่ใน [architecture.md §4 "BFF ในแอปนี้"](../architecture.md)
ที่เหลือของข้อ 14 (Orders, Catalog, Insights, Notes/Calendar, Command Center, Clients ส่วนอื่น) คือเฟส B

**เฟส B — Orders ฝั่ง server ✅ (2026-12-15):** BFF ครบ 12 endpoint ตาม contract + mock upstream ที่จำลองหลังบ้าน
(ส่ง webhook เอง) + contract test ทั้งสองฝั่ง ยังเหลือฝั่ง FE (สลับหน้าจอ Orders ไปอ่าน BFF, ลบ timer 3 ตัว, ข้อ 15–16)

**เฟส B — Orders ฝั่ง FE รอบ 1 (หน้า book ของสินค้า) ✅ (2026-12-15):** `useOrderBook` / `useClientReadiness` /
`useRosterReadiness` อ่าน `GET /order-books/{productId}` และ `GET /order-readiness` ในโหมด http
(`src/features/orders/api/order-book.api.ts`) โหมด mock ยังอ่าน store เหมือนเดิม มี test เทียบสองโหมดกับทุก book ใน fixture
(`src/server/testing/order-book.wiring.test.ts`) เพิ่ม `OrderBook.confirmed` / `confirmedAmount` (Changelog 0.4.0)
แถว "ลูกค้าของ IC อื่น N รายการ" ใช้ `otherIcs` (Changelog 0.5.0) และ order `SENT` เป็น phase `PROCESSING`

**เฟส B — Orders ฝั่ง FE รอบ 2 (แท็บของ Order Management) ✅ (2026-12-15):** "ทั้งหมด" (รวมแท็บ Orders ใน profile ลูกค้า)
และแท็บโต๊ะ 4 แท็บอ่าน `GET /orders/records` ส่วน Stock / TFEX / Mutual Fund อ่าน `GET /transactions` ทีละหน้า
(`src/features/orders/api/records.api.ts`, `hooks/use-records.ts`) โหมด mock สร้างแถวจาก store ด้วยฟังก์ชันเดิมที่ย้ายไป
`lib/record-rows.ts` / `lib/all-orders.ts` ทั้งสองโหมดได้แถวชนิดเดียวกัน modal ของแถวเปิดจาก id (`RecordReceipts.tsx`)
มี test เทียบสองโหมดทุกแท็บ ชิป ขอบเขตลูกค้า และการเรียง (`src/server/testing/order-records.wiring.test.ts`)
ต่างโดยตั้งใจ (Decision log): ช่องค้นหาของโหมด http จับคู่ทีละแถวตาม `q` ของ contract และ `?flash=` เจอเฉพาะแถวในหน้าที่เปิดอยู่
ยังอ่าน store ในโหมด http: ปุ่มสร้างคำสั่งซื้อ, modal คำสั่งซื้อ, กระดิ่ง (รอบ 3–4) และ `ClientOrdersDetail` (ลบแล้ว ข้อ 21)

**เฟส B — Orders ฝั่ง FE รอบ 3 (ฟอร์มจองและ mutation) ✅ (2026-12-15):** ในโหมด http mutator 4 ตัวของ `OrdersProvider`
(`placeOrder`, `cancelBooking`, `sendRequirementRequest`, `sendProposal`) ยิง BFF (`src/features/orders/api/order-writes.api.ts`)
แล้ว invalidate query ที่เกี่ยวข้อง จองซื้ออัปโหลดหลักฐานก่อน (`POST /order-evidence` แบบ multipart) แล้วส่ง `evidenceId` ไปกับ `POST /bookings`
timer 3 ตัวไม่ทำงานในโหมด http แล้ว: หลังบ้านจำลองอยู่ใน mock upstream และส่งผลกลับทาง webhook → SSE (ช่วงเวลาเท่าเดิม 10 / 12 / 15 วินาที)
โหมด mock ยังใช้ store และ timer เดิมเพื่อให้ UI เหมือนเดิม หน้าที่อ่านผลของ mutation ย้ายไปอ่าน BFF ในโหมด http ด้วย:
ความพร้อมในฟอร์มจอง (`useFormReadiness`), Proposal ของสินค้า (`useProductProposals` → `GET /proposals`) และสินค้าที่ปิดรับจองใน
`CreateOrderButton` (`useUnbookableIds` → `GET /order-books?desk=`) มี test ครบทุก mutation พร้อมไทม์ไลน์หลังบ้าน
(`src/server/testing/order-writes.wiring.test.ts`) และทดสอบฟอร์มจองจริงใน browser กับ build โหมด http แล้ว
ยังอ่าน store ในโหมด http: กระดิ่งและ modal คำสั่งซื้อ (รอบ 4), สถานะ "ปิดรับ/กำลังดำเนินการ" ของการ์ดใน Product Catalog (เฟส Catalog)

**เฟส B — Orders ฝั่ง FE รอบ 4 (กระดิ่ง) ✅ (2026-12-17):** ในโหมด http แถวคำสั่งซื้อในกระดิ่งมาจาก `GET /order-activities`
(`src/features/orders/api/order-activities.api.ts`) refetch ตาม SSE และหลัง mutation ของ IC เอง ใบคำสั่งซื้อ
(`OrderSubmissionDetailModal`) อ่าน book ของสินค้าเดียวด้วย `useOrderBook` และ `?flash=` หาแถวได้ข้ามหน้า
Contract 0.6.0: `OrderActivity.amount` สำหรับแถว "ครบยอดแล้ว" mock upstream รับตะกร้าที่ seed เต็มอยู่แล้วและ seed activity ของ request ที่เสร็จแล้ว
มี test เทียบกระดิ่งสองโหมดและไทม์ไลน์หลังบ้าน (`src/server/testing/order-activities.wiring.test.ts`) และทดสอบใน browser ทั้งสองโหมด
(กระดิ่ง → ใบคำสั่งซื้อ → ดูใน Order Management → แถวไฮไลต์) ตรงกัน
ต่างโดยตั้งใจ: แถว "ครบยอดแล้ว" เป็นเหตุการณ์ในโหมด http (Decision log)
รอบถัดไป: ข้อ 15–16

**เฟส B — Orders ฝั่ง FE รอบ 5 (ข้อ 15–16) ✅ (2026-12-17):**

- Thai structured: แถวมี `productId` (`thai-big-data` ค่าเดียวกับที่ Orders และ Catalog contract ใช้) ทุกจุดใช้ค่านี้แทน `thaiBookableId(theme)` (ลบแล้ว)
  route ย้ายเป็น `/product-catalog/thai-structured/[productId]` (`thaiStructuredPath()` ใน `src/lib/routes.ts`) ลิงก์ธีมแบบเดิม redirect ไปที่อยู่ใหม่
- ขั้นต่ำและเป้าหมายบนหน้าจออ่านจาก book (`OrderBook.minTicket` / `targetAmount` = BFF card ในโหมด http, store ในโหมด mock):
  `amountCheck(book, cash, raw)` (ฟอร์ม, footer, หน้าสรุป), แถว "ลงทุนขั้นต่ำ" (`structuredProductRows(..., minTicket)` ในหน้าสินค้าและ `ProductTermsModal`),
  และ "ขั้นต่ำ …" ใน picker ของ `CreateOrderButton` (`useMinTicketLabels` จาก `GET /order-books?desk=`) ในโหมด http จองไม่ได้จนกว่า book จะโหลด
- `THAI_MIN_TICKET` / `THAI_NOTIONAL` / `GB_MIN_TICKET` / `globalBondQuotaUsd` เหลือเป็น input ของ mock fixture เท่านั้น
  (Catalog BFF ยังไม่ทำ หน้าสินค้ายังอ่านแถวจาก catalogue mock จนถึงเฟส Catalog)
- มี test เทียบ card ของ BFF ทุกสินค้า (110 ตัว) กับค่าที่โหมด mock แสดง และ `productId` ของ Thai (`src/server/testing/order-terms.wiring.test.ts`)
  ทดสอบใน browser ทั้งสองโหมดแล้ว: หน้า Thai/Global FCN/Global bond, redirect ลิงก์ธีมเดิม, บรรทัดขั้นต่ำและ "ต่ำกว่าขั้นต่ำ" ในฟอร์มจอง ตรงกัน
- รอบถัดไป: เฟส B โดเมน Product Catalog (ข้อ 17, 20)

**เฟส B — Product Catalog** แบ่ง 6 รอบ หยุดให้ review ทุกรอบ: (1) Structured products Global/Thai (2) Top Idea + Investment Solution + ข้อ 17
(3) Bonds (4) Funds (5) ค้นหา/อันดับ + documents (ข้อ 20) (6) ข้อมูลตลาด/หุ้น/DR/ETF + Advisory

**Catalog รอบ 1 (Structured products) ✅ (2026-12-17):**

- Mock upstream `src/server/be/mock/catalog.ts`: `GET /v1/structured-products` (desk, couponMin/Max, ids, status, topPick, limit/offset) และ `/{productId}`
  แปลง fixture เป็นรูปตาม contract (ชื่อ/sector ของ underlying จาก `structured-product/lib/ticker-info.ts`)
- BFF `src/server/bff/catalog.ts` ส่งต่อตรง ๆ + `/api/v1/catalog/structured-products` และ `/{productId}`
- FE `src/features/catalog/api/structured-products.api.ts`: shelf หน้าแรก (`useStructuredShelf`), หน้า All (`useStructuredProducts` คืน products/total/updatedAt),
  term sheet, ตาราง Thai และหน้า Thai อ่าน BFF ในโหมด http โดย FE เขียนข้อความเอง (endpoint รับ `lang`)
- สถานะปิดรับ/กำลังดำเนินการของการ์ดใน catalog (`useClosedProductIds`, `useProcessingProductIds`) อ่าน card ของ Orders ในโหมด http
- ต่างโดยตั้งใจในโหมด http (ผู้ใช้ตกลง, Decision log): tenor เดียวบนการ์ด, จำนวน `page.total` จริง, ลำดับและเวลาอัปเดตของหน้า All
- Test: `mock.contract.test.ts` (structured products) และ `src/server/testing/catalog-structured.wiring.test.ts` (ทุกสินค้า Global/Thai เทียบ fixture)
  ทดสอบใน browser สองโหมด: term sheet, หน้า Thai และแท็บ Related ของหุ้นตรงกัน ส่วนแท็บ Global/Thai ต่างที่ tenor และสินค้าที่หลังบ้านจำลองส่งคำสั่งซื้อไปแล้ว
- ยังอ่าน fixture แบบ sync (ทำในรอบหลัง): `page-breadcrumbs` (`findProductById`), `TOP_PICKS` ใน `house-view-data` / `product-search-index` /
  `product-trending-data` / `stock-product-detail-data`, `bookable-products` ของ Orders
- รอบถัดไป: Catalog รอบ 2 (Top Idea + Investment Solution + ข้อ 17)

**งานคั่น: คำอธิบาย field ใน OpenAPI ✅ (2026-12-17):** ทุก property ของ schema, parameter และ response header ใน `docs/api/openapi/**` (~1,700 จุด)
มี `description` ภาษาอังกฤษ + ภาษาไทย ตามรูปแบบใน conventions §2 และอ้าง Q-xx ในจุดที่ยังเป็นคำถามเปิด
`npm run api:lint` บังคับด้วย `scripts/check-api-descriptions.mjs` (บอก `ไฟล์:บรรทัด` ที่ขาด) ตรวจแล้วว่าเปลี่ยนเฉพาะ description (โครงสร้างเหมือนเดิม)
Changelog patch ทุก contract

**Catalog รอบ 2 (Top Idea + Investment Solution + ข้อ 17) ✅ (2026-12-17):**

- Contract 0.3.0: `TopIdea.imageUrl` (null = portal วาดรูปของ sector เอง หรือ banner เรียบสำหรับ sector ที่ไม่รู้จัก)
- Mock upstream: `GET /v1/top-ideas`, `/{ideaId}`, `/v1/investment-solutions`, `/{solutionId}` (404 `NOT_FOUND`) จาก fixture
  (`ideaId` = slug ของ sector, `productIds` = ลำดับของ `TOP_IDEA_DETAIL_PRODUCTS` / `INVESTMENT_SOLUTION_DETAIL_PRODUCTS`)
- BFF: รายการส่งต่อตรง ๆ; `/catalog/top-ideas/{ideaId}` และ `/catalog/investment-solutions/{solutionId}` เป็น aggregate
  (รอตัวหลักก่อน 404 ส่งต่อ แล้วดึง `/structured-products?ids=` ทีละ 50 ผ่าน `settle` → `unavailable`)
- FE `src/features/catalog/api/top-ideas.api.ts`: `useTopIdeas(shelf)`, `useTopIdea(ideaId)`, `useInvestmentSolutions()`, `useInvestmentSolution(id)`
  (หน้า detail ได้ `{ idea|solution, products }` ตัดสินค้าที่ปิดรับแล้ว) หน้าตาของแพ็กเกจอยู่ที่ `solutionPresentation(id)` ใน FE
- ข้อ 17: route `top-idea/[sector]` → `[ideaId]` ลิงก์เดิมแบบชื่อ sector `router.replace` ไป id; not-found มาจาก API; การ์ด/hero ใช้ `imageUrl`
  ถ้ามี ไม่งั้นใช้รูปของ sector (sector ที่ไม่รู้จักได้ไอคอนหลอดไฟ)
- ต่างโดยตั้งใจในโหมด http (Decision log): แถบ Top Idea และหน้า "ทั้งหมด" แสดงธีมละ 1 ใบ (fixture วนซ้ำ)
- Test: `mock.contract.test.ts` (top ideas, investment solutions) และ `src/server/testing/catalog-ideas.wiring.test.ts`
- `page-breadcrumbs` ยังอ่าน fixture แบบ sync (`findTopIdea`, `getInvestmentSolution`) เหมือนสินค้าอื่น
- รอบถัดไป: Catalog รอบ 3 (Bonds)

**Catalog รอบ 3 (Bonds) ✅ (2026-12-18):**

- Mock upstream `src/server/be/mock/catalog-bonds.ts`: `/v1/fixed-income-bonds` (market, issuerId, status, offerType แบบ contains, riskLevel, couponBand, offset),
  `/{bondId}`, `/v1/fixed-income-issuers`, `/{issuerId}` (ครบ 8 บริษัท), `/v1/global-bonds` (ตัวกรองตาม contract), `/v1/global-bond-issuers`, `/{issuerId}`
  อ่าน fixture ทุกรูปแบบวันที่ (เดือนไทย/อังกฤษ ปี พ.ศ./ค.ศ.) เป็น ISO; global bond = หุ้นกู้ของ issuer เอง (`gb-<id>` จองได้ทุกตัว)
- BFF: list ส่งต่อตรง ๆ; aggregate หน้าบริษัท (issuer + ตลาดแรก/ตลาดรอง) และหน้า issuer (issuer + bonds + recommended) ผ่าน `settle`
- FE `src/features/catalog/api/bonds.api.ts`: แท็บ Fixed Income, หน้าหุ้นกู้, หน้าบริษัท, ตัวเลือกบริษัทในตัวกรอง (`useFixedIncomeFilterCompanies`),
  แท็บ Global Bond (`useGlobalBondTopPicks`, `useRecommendedIssuers`), หน้า "ทั้งหมด" (`useOverseasBonds` คืน bonds + updatedAt), หน้า issuer (`useGlobalBondIssuer` คืน issuer + การ์ด)
  FE เขียนข้อความเอง (dictionary ใหม่: `opensIn`, `opensSoon`, `secured`, `riskLevel`, `remaining`, `anytime`, `minSubscription`)
- โลโก้หุ้นกู้ไทยเป็น URL (`logo`) แทน `logoIdx`; `GlobalBondIssuerId` เป็น string (backend ส่ง issuer ใหม่ได้)
- ต่างโดยตั้งใจในโหมด http (Decision log): อายุ/วันครบกำหนด/ป้ายสถานะของหุ้นกู้ไทยคิดจากวันที่, ไม่มี "ติดตามแล้ว", Top pick/หน้า "ทั้งหมด" ของ Global bond เป็นหุ้นกู้ของ issuer (16 ตัว),
  การ์ด recommended ใต้หน้า issuer, เวลาอัปเดตของบริษัทที่ fixture สร้างจากหุ้นกู้
- Test: `mock.contract.test.ts` (bonds) และ `src/server/testing/catalog-bonds.wiring.test.ts` (ทุกหุ้นกู้ไทย/บริษัท/issuer เทียบ fixture, ตรึงวันที่)
- ยังอ่าน fixture แบบ sync (รอบหลัง): `bookable-products` ของ Orders, ค้นหา/สินค้ายอดนิยม/related products/house view/calendar, `page-breadcrumbs`,
  เวลาอัปเดตของตาราง Recommended issuers (เขียนตายตัวในแท็บ Global Bond), ปุ่มเอกสาร (ข้อ 20)
- รอบถัดไป: Catalog รอบ 4 (Funds)

**Catalog รอบ 4a (Funds: รายการ ธีม ตัวกรอง วางแผนภาษี) ✅ (2026-12-18):** แบ่งรอบ 4 เป็น 4a/4b เพราะหน้ากองทุนอ่าน fixture แบบ sync ~25 component

- Mock upstream `src/server/be/mock/catalog-funds.ts`: `/v1/funds` (q, ids, category, taxSavingType, dividendPolicy, investmentStyle, amcId, riskLevel, tag, sort, cursor),
  `/v1/fund-themes`, `/{themeId}`, `/v1/fund-filter-options`, `/v1/tax-saving-rules` กองทุนละ 1 record (28 กอง) attribute ตัวกรองมาจาก helper เดียวกับตัวกรองของ portal
- BFF: list ส่งต่อตรง ๆ; aggregate หน้าธีม (theme + `/funds?ids=` ทีละ 50) ผ่าน `settle`
- FE `src/features/catalog/api/funds.api.ts`: กล่อง top performers ในแท็บ (`useFundGroup`), หน้า top performers (`useFundGroupGrid` คืน funds + asOf),
  ธีม (`useFundThemes`, `useFundTheme` คืน theme + funds + asOf, not-found มาจาก API), ตัวกรอง (`useFundScreener(scope, filter)` กรองที่ server, chip จาก `useFundFilterOptions`),
  วางแผนภาษี (`useTaxSavingFunds(type)`, `useTaxSavingRules` + `taxSavingMaxInvestment(income, rule)`)
- Logic ตัวกรองย้ายไป `mutual-fund/lib/mutual-fund-filter.ts`; `MutualFundThemeId` เป็น string; การ์ดใช้ `sparkline`/`isHighlight` จาก backend ถ้ามี
- Spec 0.3.1 (คำอธิบายเท่านั้น): `category=TAX_SAVING` = ทุกกองทุนที่มี `taxSavingType`
- ต่างโดยตั้งใจในโหมด http (Decision log): กองทุนละ 1 ใบ (ไม่วนให้ครบ 16) และเรียงตามผลตอบแทน 1 ปี / A–Z, แท็บทั้งหมด/ลดหย่อนภาษี/อื่นๆ มีกองทุนจริง,
  แท็บที่ fixture ไม่มีรายการว่าง (fixture ใช้หุ้นทั่วโลกแทน), กองทุน 3 ตัวที่ fixture เขียนสองแบบใช้ record ของธีม, "ข้อมูล ณ" = navDate ล่าสุด, วางแผนภาษีมีเพดานบาทและกองทุนตามประเภท
- Test: `mock.contract.test.ts` (mutual funds) และ `src/server/testing/catalog-funds.wiring.test.ts` (การ์ดทุกกอง ทุกแท็บ ธีม ตัวกรอง 9 แบบ เทียบ fixture)
- ยังเป็น mock (รอบ 4b): รายละเอียดกองทุน (`useMutualFund`) และ NAV history; บทวิเคราะห์กองทุน (`useMutualFundCatalog().insights`) เป็นของ insights contract
- รอบถัดไป: Catalog รอบ 4b (รายละเอียดกองทุน + NAV history)

**Catalog รอบ 4b (รายละเอียดกองทุน + NAV history) ✅ (2026-12-18):**

- Mock upstream: `/v1/funds/{fundId}` (อ่านข้อความของ fixture กลับเป็นค่า: %, เงิน, วันที่ไทย/อังกฤษ, เวลาตัดรอบ, T+n) และ `/v1/funds/{fundId}/nav-history?from=`
- BFF: ส่งต่อตรง ๆ ทั้งสอง route (`/api/v1/catalog/funds/[fundId]`, `/nav-history`)
- FE: `mutualFundEndpoint` (ย้ายไป `funds.api.ts`, รับ `lang`) เขียนข้อความเองด้วย dictionary ใหม่ `fund.detail.values` (th/en);
  `useFundNavHistory` แทน `getNavHistory` ในกราฟ (มี skeleton ระหว่างโหลด); หน้ากองทุนในแท็บ catalog (`CatalogStateDetail`) อ่านผ่าน `useMutualFund` เหมือน route
- ต่างโดยตั้งใจในโหมด http (Decision log): ข้อความ/วันที่ตามภาษา, นโยบายค่าเงินของกองทุนต่างประเทศ, หัวหน้ากองทุนใช้ค่าเดียวกับการ์ด, UGISFX-N ใช้ record ของกองทุน
- Test: `mock.contract.test.ts` (ทุกกองทุน + NAV history) และ `catalog-funds.wiring.test.ts` (หน้ากองทุนทุกกอง, NAV history ทุกกอง, UGISFX-N ทั้งสองภาษา)
- ยังอ่าน fixture แบบ sync: `page-breadcrumbs` (สัญลักษณ์กองทุน), สินค้าที่เกี่ยวข้องของบทวิเคราะห์/หุ้น, Orders (`order-mock-data`)
- พบใน fixture (ยังไม่แก้ เพื่อให้โหมด mock เหมือนเดิม): `defaultDetailFields` สุ่มลำดับหลักทรัพย์ด้วย `sort(() => rnd() - 0.5)` ผลจึงขึ้นกับ JS engine
  — ใน Chrome ขั้นต่ำการลงทุน/วันจดทะเบียน/มูลค่าทรัพย์สินของกองทุนที่สร้างเอง ไม่ตรงกับใน Node (mock upstream และ test) ถ้าจะแก้ ให้เปลี่ยนเป็น Fisher–Yates ด้วย `rnd`
- รอบถัดไป: Catalog รอบ 5 (ค้นหา/อันดับ + เอกสาร ข้อ 20)

**Catalog รอบ 5a (ค้นหา + อันดับ) ✅ (2026-12-18):** แบ่งรอบ 5 เป็น 5a (ค้นหา + อันดับ) และ 5b (เอกสาร ข้อ 20)

- Mock upstream `src/server/be/mock/catalog-search.ts`: `/v1/product-search` (q ≥ 2 ตัวอักษร, category, ไม่เกิน 20, ตัดสินค้าที่ book ปิดแล้วและไม่ได้รอ back office)
  และ `/v1/product-rankings` (category) สร้างจาก `PRODUCT_SEARCH_INDEX` / `PRODUCT_TRENDING_GROUPS`
- BFF: ค้นหาส่งต่อตรง ๆ; อันดับเป็น aggregate (`settle`: `/order-books` ทุก desk + `/fx-rates`) กลุ่ม FILL ตัด book ที่ไม่ OPEN, เติม `fill`,
  เรียงตามยอดจองคิดเป็นบาท; ส่วนที่ล้มเหลวอยู่ใน `unavailable` (spec 0.4.0 เพิ่ม field นี้)
- FE `src/features/catalog/api/search.api.ts`: `productSearchEndpoint(q, chip)` (http: debounce 250 ms, คงผลเดิมระหว่างโหลดด้วย `useEndpoint({ keepPrevious })`, skeleton ตอนรอผลแรก)
  และ `productTrendingGroupsEndpoint` (ย้ายมาจาก `catalog.api.ts`) แถวจาก backend มี target แบบ `{ kind: "ref" }`; `openProductRef` ดึงสินค้ารายตัวก่อนเรียก navigation เดิม
- `TrendingFill` รับ `{ taken, target, currency, pct }` (`fillForItem`: BFF `fill` หรือ book ฝั่ง browser ในโหมด mock); `catalogStamp` ย้ายไป `src/lib/format/catalog-stamp.ts`
- ต่างโดยตั้งใจในโหมด http (Decision log): ลำดับผลค้นหา (ขึ้นต้นด้วยคำค้นก่อน / ไม่พิมพ์ = ตามชื่อ), พิมพ์ตัวเดียว = ดูรายการ, Global FCN title/subtitle สลับ,
  subtitle ของอันดับไม่มีตัวเลข, Highlight/CIO View ของกลุ่ม FILL เรียงตามยอดจอง
- Test: `mock.contract.test.ts` (search + rankings) และ `src/server/testing/catalog-search.wiring.test.ts` (คำค้น 9 คำ × 5 แท็บ, browse, การเปิดผล, อันดับทุกกลุ่ม, กรณี book ล่ม)
- เทียบใน browser (3100 http / 3000 mock): ทุกจุดที่ต่างตรงกับ Decision log; การกดแถวอันดับ 6 กลุ่มและผลค้นหาเปิดหน้าเดียวกัน
  — หมายเหตุ: basket ที่ seed จองเต็มแล้ว (เช่น AAPL - AMZN - NFLX, Thai Chips) back office จะเก็บไปหลัง 10 วินาทีทั้งสองฝั่ง (`collectSeededBaskets`) server ที่เปิดไว้นานจึงไม่แสดงแถวเหล่านี้ ส่วน mock ที่เพิ่งโหลดหน้ายังแสดงอยู่
- คำถามเปิด: ควรเพิ่ม field ตัวเลข (yield/coupon/tenor) ใน `RankingItem` เพื่อให้ subtitle เหมือนเดิมหรือไม่
- รอบถัดไป: Catalog รอบ 5b (เอกสาร ข้อ 20: `/documents/{documentId}`, `/documents/package`, ปุ่มดาวน์โหลด)

**Catalog รอบ 5b (เอกสาร ข้อ 20) ✅ (2026-12-18):**

- ช่องทาง binary: `UpstreamRequest.binary`/`headers` และ `callUpstreamRaw` (`src/server/be/upstream.ts`, `http.ts` ส่งต่อเฉพาะ header ของไฟล์) ใน route ใช้ `upstreamRaw` จาก `bffRoute` (refresh token ครั้งเดียวเหมือน `upstream`)
- Mock upstream `src/server/be/mock/documents.ts`: `/v1/documents/{documentId}/content` ตอบไฟล์ตัวอย่าง (PDF/XLSX ที่สร้างขึ้น ขนาดเท่า `sizeBytes`, `Range` → 206, ไม่พบ = 404 `DOCUMENT_NOT_FOUND`)
  `document-refs.ts` เป็นที่เดียวที่สร้าง `DocumentRef` (Structured ทุกตัว 6 ไฟล์ตาม sheet เดิม, หุ้นกู้ไทย, Global bond Factsheet/Term Sheet)
- BFF `src/server/bff/documents.ts`: `/documents/{documentId}` (stream, `disposition`, `Range`, `Cache-Control: private, max-age=300`, `nosniff`)
  และ `/documents/package` (สูงสุด 20 ไฟล์ ดึงพร้อมกัน แล้วรวมเป็น ZIP ด้วย `src/server/zip.ts` ซึ่งเขียนเองด้วย `node:zlib` ไม่เพิ่ม dependency)
- FE `src/lib/api/documents.ts` (`documentHref`, `documentPackageHref`, `downloadFrom`, `fileSizeText`):
  `PackageFilesModal` โหมด http อ่าน `packageDocumentsEndpoint` (skeleton / ข้อความเมื่อโหลดไม่ได้) และดาวน์โหลด ZIP จริง;
  ปุ่มเอกสารของหุ้นกู้ไทย และปุ่ม Factsheet / Term Sheet ของ Global bond ดาวน์โหลดจาก `href` — โหมด mock ไม่มี `href` ปุ่มจึงเหมือนเดิม
- Spec 0.4.1 (เพิ่ม response/คำอธิบายของ documents ไม่ breaking) และ Decision log 6 แถว
- Test: `mock.contract.test.ts` (documents: รายการไฟล์, ขนาด, header, magic bytes, Range, 404) และ `src/server/testing/catalog-documents.wiring.test.ts`
  (ไฟล์ตรงกับ backend ทุก byte, inline/attachment, Range, 400/401/404, ZIP มีไฟล์ครบตามชื่อ, ตรวจ `ids`/`fileName`, ไฟล์หนึ่งล่ม = 503, รายการใน sheet = รายการเดิม, ลิงก์หุ้นกู้/Global bond)
- เทียบใน browser (3100 http / 3000 mock): ข้อความใน package sheet ทั้ง Global และ Thai FCN ตรงกันทุกตัวอักษร; http ดาวน์โหลด ZIP (unzip ผ่าน, PDF/XLSX เปิดได้), Fund Fact Sheet ของหุ้นกู้ และ Factsheet ของ Global bond; mock ยังเป็น `alert()` / ปุ่มไม่ทำอะไร
- ยังไม่ต่อ: ลิงก์หนังสือชี้ชวนของกองทุน (`FundDetail` ยังไม่มี `documents` ใน spec), PDF ของ House View/Research (โดเมน insights) และปุ่ม Download documents ของ Robo/Definit (รอบ 6)
- รอบถัดไป: Catalog รอบ 6 (market data / หุ้น / DR / ETF + Advisory)

**Catalog รอบ 6a (ข้อมูลตลาด: แท็บ Stock, ดัชนี, sector, DR/ETF) ✅ (2026-12-18):** แบ่งรอบ 6 เป็น 6a (ข้อมูลตลาด) 6b (หุ้นรายตัว: quote, depth, กราฟ, related, corporate actions) และ 6c (Advisory)

- Mock upstream `src/server/be/mock/catalog-markets.ts`: `/v1/markets/{market}/overview`, `/v1/market-indices/{id}/constituents`, `/v1/market-sectors/{id}/constituents`
  (sort, cursor, `total` จริง, สมาชิกตัวละครั้ง), `/v1/depositary-receipts`, `/v1/etfs` (issuer, country) สร้างจาก fixture ของแท็บ Stock; id = route slug ของหน้า
- BFF ส่งต่อตรง ๆ 5 route (`/api/v1/markets/…`, `/market-indices/…`, `/market-sectors/…`, `/depositary-receipts`, `/etfs`)
- FE `src/features/catalog/api/markets.api.ts`: `marketCatalogEndpoint`, `marketIndexPageEndpoint`, `industrySectorPageEndpoint`, `listedProductsEndpoint` (ย้ายจาก `catalog.api.ts`) แปลงตัวเลขเป็นข้อความที่หน้าจอใช้;
  layout ของตลาดยังเป็นของ FE (`MARKET_CATALOG`); poll 30 วินาที (tier ของ market data)
  - `MarketCatalog` มี `status`, `drs`/`etfs`, `updatedAt` แทนค่าคงที่ที่ component อ่านตรง (`MARKET_STATUS`, `STOCK_DR_ROWS`, `MARKET_LATEST_UPDATE`)
  - `StockDetailList` โหมด http โหลดสมาชิกหน้าถัดไปด้วย `useInfiniteQuery` และให้ backend เรียง (`fetchMemberPage`); ลิงก์ดัชนี/sector ใช้ id จาก backend (`indexHref`, `sectorHref`)
  - หน้า DR/ETF อ่าน `useListedProducts`
- Spec 0.5.0: `ListedProductPage.asOf`; Decision log 10 แถว
- Test: `mock.contract.test.ts` (market data) และ `src/server/testing/catalog-markets.wiring.test.ts` (แท็บ Stock ทั้งสองตลาด, หน้าดัชนี/sector, การเรียงจาก backend, slug ที่ไม่ใช่ดัชนี/sector, DR/ETF — ข้อยกเว้นทุกข้อเขียนไว้หัวไฟล์)
- เทียบใน browser (3100 http / 3000 mock, 9 หน้า + การกด): แท็บ Stock ไทยต่างแค่ "0.00%" ของ sector ที่ไม่เปลี่ยน; แท็บ US ต่างที่ราคามีจุลภาค, เวลาอัปเดต, ชื่อ/ตัวเลข/สี teal ของ heatmap;
  หน้าดัชนี/sector/DR/ETF ต่างที่จำนวนและรายการสมาชิก (ตัวละครั้ง ไม่วนซ้ำ) — ตรงกับ Decision log ทุกข้อ; กดการ์ดดัชนี แท็บดัชนี แถว sector และแท็บ sector เปิดหน้าเดียวกันทั้งสองโหมด
- คำถามเปิด: `IndexQuote`/`SectorQuote` ไม่บอกตลาด FE จึงหาตลาดจากรูปแบบ id (`index-th-…`, `us-…`) ควรเพิ่ม `market` หรือกำหนดรูปแบบ id ใน contract
- รอบถัดไป: Catalog รอบ 6b (หุ้นรายตัว)

**Catalog รอบ 6b (หุ้นรายตัว: Market Info) ✅ (2026-12-18):** แบ่งหุ้นรายตัวต่อเป็น 6b (Market Info) และ 6c (Related Product + Company events) ส่วน Advisory เลื่อนเป็น 6d

- Mock upstream `src/server/be/mock/catalog-securities.ts`: `/v1/securities/{symbol}`, `/depth`, `/price-series?range=` (range ผิด = 400, symbol ไม่รู้จัก = 404) แปลงข้อความของ fixture หุ้นรายตัวกลับเป็นตัวเลขตาม contract
- BFF ส่งต่อตรง ๆ 3 route (`/api/v1/securities/{symbol}`, `/depth`, `/price-series`)
- FE `src/features/catalog/api/securities.api.ts`: `stockProductDetailEndpoint` (ย้ายจาก `catalog.api.ts`; quote + depth พร้อมกัน, poll 5 วินาที) และ `stockPriceSeriesEndpoint` (`useStockPriceSeries`, 1D poll 1 นาที, `keepPrevious`)
  - `MarketInfoBody` อ่านกราฟจาก `useStockPriceSeries` แทน `getStockQuoteHistory`; ตัวช่วยเขียนตัวเลขย้ายไป `stock/lib/quote-text.ts` (ใช้ร่วมกับ `markets.api.ts`)
- Spec ไม่เปลี่ยน; Decision log 5 แถว
- Test: `mock.contract.test.ts` (Market Info) และ `src/server/testing/catalog-securities.wiring.test.ts` (CPALL, BBL, AAPL, TAIWAN19 เทียบ fixture ทุก field ยกเว้นข้อที่เขียนไว้หัวไฟล์, 404/slug ดัชนี, กราฟทุกช่วง)
- เทียบใน browser (3100 http / 3000 mock; หน้า CPALL, BBL, AAPL, TAIWAN19 และกดช่วงกราฟ 5D/1Y/5Y): ข้อความทั้งหน้าต่างกันแค่ Best Bid/Offer (49.50 · 3,129,800 แทน 67.00/60.00) และเส้นกราฟเหมือนกันทุกช่วง;
  สีของ Time & Sales ความยาวแถบ order book และ popup Advance Data ต่างตาม Decision log (ตรวจใน wiring test); ไม่มี error ใน console
- รอบถัดไป: Catalog รอบ 6c (Related Product + Company events)

**Catalog รอบ 6c (หุ้นรายตัว: Related Product + Company events) ✅ (2026-12-18):**

- Mock upstream (`catalog-securities.ts`): `/v1/securities/{symbol}/related-products` (DR, ฟิวเจอร์ส และ id ของสินค้าจาก fixture: BBL ครบทุกหมวด, ADVANC มีแค่ DR, ตัวอื่นมีแค่ฟิวเจอร์ส; Global bond ใช้หุ้นกู้ของ issuer ที่ ISIN ตรงกัน)
  และ `/v1/securities/{symbol}/corporate-actions?from&to` (ตามวัน ex-date, วันที่ผิดหรือ from > to = 400); `/v1/fixed-income-bonds` และ `/v1/global-bonds` รับ `ids`
- BFF: `/api/v1/securities/{symbol}/related-products` เป็น aggregate (`settle` 4 หมวด, `unavailable`; helper `byIds` ใช้ร่วมกับ Top Idea / Investment Solution / fund theme) และ `/corporate-actions` ส่งต่อตรง ๆ
- FE `src/features/catalog/api/stock-tabs.api.ts`: `stockRelatedProductsEndpoint` (ใช้ตัวแปลงการ์ดของแต่ละ catalog, หมวดว่างไม่มี chip) และ `stockCompanyEventsEndpoint` (ทีละเดือน, ช่วง = grid 6 สัปดาห์, `keepPrevious`)
  - `StockCompanyTab` ถือเดือนที่แสดงเองและส่งให้ `useStockCompanyInfo(symbol, month)`; จุดเริ่มต้นและ "วันนี้" มาจาก `companyCalendarStart()` (mock = เมษายน 2026 ตาม fixture, http = วันจริง)
- Spec 0.6.0: `ids` ของรายการหุ้นกู้ทั้งสอง; Decision log 5 แถว
- Test: `mock.contract.test.ts` (Related Product + Company) และ `src/server/testing/catalog-stock-tabs.wiring.test.ts` (BBL/ADVANC/CPALL เทียบ fixture, ปฏิทินเมษายน 2026 ตรงกับ fixture ทุก field, ช่วงวันที่ที่ขอ, เครื่องหมายนอกเดือน, หมวดที่ล้มเหลวหาย chip)
  - เทียบใน browser (3100 http / 3000 mock; BBL ทุก chip, ADVANC, CPALL, ปฏิทิน BBL): ปฏิทินเมษายน 2569 เหมือนกันทั้งข้อความและเครื่องหมายสีจาง (http เปิดที่ธันวาคม 2569 แล้วย้อนไป);
    DR, ฟิวเจอร์ส และกองทุนต่างตาม Decision log เท่านั้น; การ์ด structured/หุ้นกู้ต่างตามข้อยกเว้นของรอบ 1–4 (tenor 12 เดือน, อายุหุ้นกู้จากวันที่, Global bond ของ issuer เอง); ไม่มี error ใน console
- ข้อสังเกต (นอกขอบเขตรอบนี้): ตาราง Thai FCN ในแท็บ Related Product โหมด http แสดง "ยังไม่มีสินค้าที่เปิดขาย" เพราะ `useOpenProducts` ซ่อนสินค้าที่ Orders บอกว่ามีคำสั่งซื้อออกไปแล้ว
  (thai-big-data / thai-magnificent-7 ปิดจอง และ thai-chips มีการ์ด desk สถานะ processing ใน mock backend ของ Orders) ส่วนโหมด mock store ของ FE ไม่มีคำสั่งเหล่านั้น — เป็นความต่างของข้อมูล Orders สองโหมด ไม่ใช่ของ Catalog
- รอบถัดไป: Catalog รอบ 6d (Advisory)

**Catalog รอบ 6d (Portfolio Advisory: Robo Advisory + Definit) ✅ (2026-12-18):**

- Mock upstream `src/server/be/mock/catalog-advisory.ts`: `/v1/advisory-plans?type=&clientId=` จาก fixture ของแผน (type ผิด = 400, ลูกค้านอก book = 403 `CLIENT_NOT_IN_BOOK`), `suitability` ตามกฎ ceiling เดิม,
  ไฟล์ Factsheet / Risk Disclosure ต่อแผน (ดาวน์โหลดได้ผ่าน `/documents`)
- BFF `/api/v1/advisory-plans` ส่งต่อตรง ๆ
- FE `src/features/catalog/api/advisory.api.ts`: `roboAdvisoryPlansEndpoint` / `definitPlansEndpoint` รับ `clientId` (hook เรียกหลังรู้ลูกค้า, `keepPrevious`); badge ใช้ `suitabilityOf` (ค่าจาก Backend ก่อน ไม่มีจึงใช้กฎของ FE);
  ปุ่ม "ดาวน์โหลดเอกสารเพิ่มเติม" ดาวน์โหลดไฟล์ของแผนทีละไฟล์ (ปิดงานค้างจากรอบ 5b)
- Spec 0.6.1 (คำอธิบาย `type`); Decision log 4 แถว
- Test: `mock.contract.test.ts` (Advisory) และ `src/server/testing/catalog-advisory.wiring.test.ts` (การ์ด/sheet ทุก field เทียบ fixture, verdict ของ Backend = กฎของ FE สำหรับลูกค้า 3 แบบ, ลูกค้านอก book)
- เทียบใน browser (3100 http / 3000 mock; Robo Advisory และ Definit กับลูกค้า 110002 Moderate / 110003 Conservative, เปิด sheet ของแผนแรก): ข้อความหน้าและ sheet ต่างแค่ "3 - 5 ปี" ของแผนที่สอง
  (badge ความเหมาะสมตรงกันทุกการ์ด); กด "ดาวน์โหลดเอกสารเพิ่มเติม" โหมด http ได้ไฟล์ครบ 2 ไฟล์ต่อแผน; ไม่มี error ใน console
- Catalog รอบ 6 ครบแล้ว (6a–6d)

**Clients รอบ 1 (Full Profile: แท็บ KYC + Call Log) ✅ (2026-12-18):** แบ่ง Clients เป็น รอบ 1 = KYC + Call Log, รอบ 2 = Overview (aggregate), รอบ 3 = Assets + product holdings,
รอบ 4 = KYC alerts (กระดิ่ง, การ์ด, ปฏิทิน ที่ยังอ่าน `kycExpiry()` จาก fixture) + ย้ายข้อมูลติดต่อไปอ่านจาก `ClientListItem`

- Mock upstream `src/server/be/mock/clients.ts`: `/v1/clients/{id}`, `/profile`, `/kyc`, `/call-logs` (ลูกค้า desk อื่น = 403 `CLIENT_NOT_IN_BOOK`, ไม่มีรหัสนี้ = 404 `CLIENT_NOT_FOUND`,
  110008 ไม่มี KYC record = `/kyc` 404; call log เรียงใหม่สุดก่อน, `from`/`to`, cursor)
- BFF `src/server/bff/clients.ts`: `getClientKycView` (3 call ขนาน, `/kyc` 404 → ไม่ส่ง `kyc`) และ `listClientCallLogs` (ส่งต่อ `limit`/`cursor`);
  route `src/app/api/v1/clients/[clientId]/kyc` และ `/call-logs`
- FE `src/features/clients/api/client-kyc.api.ts`: `clientKycEndpoint` (profile + `nextReview` + forms) และ `clientCallLogsEndpoint` (อ่านทุกหน้า, poll 60 วิ);
  `useClientProfile` อ่านจาก request เดียวกับ `useClientKyc`; แท็บ KYC ใช้ `kycExpiryOf(nextReview)`; `ImportantForms` รับ `forms` เป็น prop;
  `ClientProfile` ให้ phone/email/วันเกิด/อายุ/สัญชาติ/ที่อยู่/risk profile เป็น `null` ได้ (HolderContact ซ่อนช่องที่ไม่มี)
- ชื่อเดือนของ call log / วันเกิด เขียนจาก array คงที่ เพราะ ICU ใหม่เขียน "Sept" ใน en-GB (บั๊กเดียวกันมีใน `order-book.api.ts` เดิม: ย้ายมาใช้ `callLogParts` ตัวเดียวกันแล้ว)
- Spec: clients contract 0.3.0 (`ClientKycView.kyc` ไม่บังคับ, อธิบาย 404 ของ `/kyc`); Decision log 5 แถว
- Test: `mock.contract.test.ts` (one client, 3 test) และ `src/server/testing/clients-kyc.wiring.test.ts` (ลูกค้าทั้ง 8 คน เทียบ fixture, shape ของ BFF, 404/403)
- เทียบใน browser (3100 http / 3000 mock; 110001, 110003, 110005, 110008 แท็บ KYC และ Call Log, dialog ฟอร์ม): Call Log ตรงกันทุกคน; KYC ต่างตาม Decision log
  (risk profile ของ 110003/110005, อายุ +1 ปี, 110008 ไม่มี risk profile และไม่มีการ์ดฟอร์ม)
- ข้อสังเกต: โหมด http เปิด `?tab=kyc` เป็นหน้าแรกหลัง login เจอ React #418 (hydration mismatch) เป็นบางครั้ง build ที่ย้อนการต่อสายแท็บ KYC ก็เป็น (3 ใน 5 ครั้ง)
  จึงไม่ได้เกิดจากรอบนี้ ยังไม่ได้หาสาเหตุ แท็บอื่นไม่เป็น
- คำถามเปิดที่เพิ่ม: Q-CL-15 (`/kyc` 404), Q-CL-16 (ฟอร์ม `EXPIRED`)

**Clients รอบ 2 (Full Profile: Overview aggregate) ✅ (2026-12-20):**

- Mock upstream `src/server/be/mock/clients.ts`: `/portfolio-summary` (จาก `assetSummary`), `/allocation`, `/holdings` (Top Holdings ของ `client-details.json`
  อยู่ในบัญชีหลัก, กรอง `accountNo`/`assetClass`), `/activities?limit=` (type เดาจากหัวข้อ, วันที่ปี 2026 เวลา 10:00 น.)
- BFF `getClientOverview` (`settle` 6 ส่วน + `/v1/clients/{id}` ที่ต้องสำเร็จ; `client` ประกอบจาก summary + allocation + ข้อมูลติดต่อจาก `/profile` + `kycNextReviewDue`;
  Top Holdings เรียงมูลค่า สูงสุด 10, % ของ AUM); route `src/app/api/v1/clients/[clientId]/overview`
- FE `src/features/clients/api/client-overview.api.ts`: `clientOverviewEndpoint` → `useClientOverview` (poll 5 นาที); ส่วนที่อยู่ใน `unavailable` เป็น `null`
  แล้วการ์ดแสดง ErrorState + ลองใหม่ (ข้อความใหม่ `allocationLoadError` / `holdingsLoadError` / `activityLoadError` ทั้ง th/en); ระหว่างโหลดแสดง `OverviewBodySkeleton`
- Spec 0.3.1 (ค่าของ `unavailable`); Decision log 5 แถว; Q-CL-17 (สีจุดต่อชนิด)
- Test: `mock.contract.test.ts` (portfolio and activity, 2 test) และ `src/server/testing/clients-overview.wiring.test.ts` (ลูกค้า 8 คนเทียบ fixture, shape, 404,
  partial failure: holdings + allocation ล้ม → `unavailable`, client ล้ม → ทั้ง call ล้ม)
- เทียบใน browser (110001, 110002, 110005, 110008): ข้อความตรงกันยกเว้นตาม Decision log — allocation ของ 110002/110005/110008 เป็นชุดของ Client Hub,
  Top Holdings เรียงตามมูลค่า (Cash / MMF ของ 110001 ขึ้นเป็นอันดับ 2), สีจุดบางรายการ; ปุ่ม "ดูทั้งหมด" ไปแท็บ Assets เหมือนกัน; ไม่มี error ใน console
- ยังเหลือ: แถบหัว (KYC countdown, contact) ยังอ่าน fixture/`/kyc` — ย้ายไปอ่าน `ClientListItem` ในรอบ 4; `/holdings` ของ mock มีแค่ Top Holdings
  ต้องขยายให้ครบบัญชีในรอบ 3 (Assets)
- รอบถัดไป: Clients รอบ 3 (Assets + product holdings)

**Clients รอบ 3 (Assets + แผงลูกค้า Client Hub + Drawer สินค้า) ✅ (2026-12-21):**

- **ตัดสินใจ:** โหมด http ใช้ `/holdings` ของลูกค้าเป็นแหล่งเดียวของบัญชี สินค้า holdings และ product holdings ทั้ง book; fixture ชุดเดียวกันทุกคน
  (`DEFAULT_ASSET_ACCOUNTS`, `asset-account-details`, `PRODUCT_SUB_DATA`) ใช้ต่อเฉพาะโหมด mock (Decision log 2026-12-21 รวม 6 แถว)
- Mock upstream `src/server/be/mock/clients.ts`: `/holdings` มีจำนวนหน่วย ราคา fx / กองทุน / ตราสารหนี้ที่สมเหตุสมผล (ค่าสมมติคงที่), `accountNo` = รหัสลูกค้า + เลขท้าย 21–27;
  เพิ่ม `/accounts`, `/liabilities` (จากแม่แบบ `getLiabilitiesDetail`), `GET /product-holdings?assetClass=` (cursor paging, `asOf`)
- BFF `getClientAssets` (`view=account|product`, ค่าอื่น 400; summary + holdings (+ accounts) ต้องสำเร็จ, liabilities ล้ม → `unavailable`) และ
  `listProductHoldings` (อ่านทุกหน้า + ชื่อ/segment จาก `/clients`, `asOf` จาก upstream; `readAllPages` รับ `onPage` เพิ่ม);
  route `src/app/api/v1/clients/[clientId]/assets` และ `src/app/api/v1/product-holdings`
- FE `src/features/clients/api/client-assets.api.ts`: `clientAssetsEndpoint` → `useClientAssets(id, view)` (summary, หนี้สิน, slices, items, details ในก้อนเดียว)
  และ `useHoldingDetail(id, view, item)` อ่านจากก้อนเดียวกัน; `assetClassProductsEndpoint` (http: `/product-holdings`, ผู้ถือต่อสินค้าใน `SubProduct.holders`);
  ลบ `useClientAssetAccounts` / `useLiabilities` / endpoint เดิม 4 ตัว; `computePosition` ย้ายไป `src/features/portfolio/lib/holding-position.ts`;
  `ClientAssetSidebarContent` รับแค่ `clientId` แล้วแสดง skeleton / ErrorState + ลองใหม่เอง
- Spec ไม่เปลี่ยน (คำอธิบาย `asOf` ตรงกับพฤติกรรมอยู่แล้ว); requirement เพิ่ม Q-CL-18 (ตัวเลขเปลี่ยนแปลงในมุมมองตามสินค้า)
- Test: `mock.contract.test.ts` (accounts, liabilities, product holdings + paging, 2 test) และ `src/server/testing/clients-assets.wiring.test.ts`
  (summary + หนี้สินตรงโหมด mock ทุกคน, ทุกบัญชี/สินค้ารวมได้เท่ากับ holdings, slices รวม 100%, shape, 400/404, drawer, liabilities ล้ม → `unavailable`)
- แก้ Drawer สินค้า: แท็บเริ่มต้นคิดจากข้อมูลที่โหลดมาแล้ว (เดิมเป็น initial state ของ `useState` โหมด http จึงเปิดแท็บ "ลูกค้า" เสมอเพราะสินค้ายังไม่มาตอน mount)
- เทียบใน browser (Assets ของ 110001/110002/110008 ทั้งสองมุมมอง, แผงลูกค้า Client Hub, Drawer "กองทุนรวม"): ต่างกันตาม Decision log เท่านั้น —
  บัญชี/สินค้า/สัดส่วนเป็นของลูกค้าเอง, ไม่มี "+1,234.00" ในมุมมองตามสินค้า, เวลาอัปเดตจาก `asOf`, Drawer แสดงสินค้า 10 ตัวพร้อมผู้ถือจริง;
  เลขบัญชีแสดงเต็ม (`11000122`) ขณะที่ fixture ปิดบางส่วน → Q-CL-19; ไม่มี error ใน console (ตัวเลขกระดิ่งบนหัวต่างกันแม้ในโหมด mock เอง ไม่เกี่ยวกับรอบนี้)
- ยังเหลือ: แถบหัว (KYC countdown, contact) และ KYC alert (กระดิ่ง การ์ด ปฏิทิน) ย้ายไปอ่าน `ClientListItem` / `kycExpiry` ในรอบ 4
- รอบถัดไป: Clients รอบ 4 (KYC alerts + แถบหัว)

**Clients รอบ 4 (KYC alerts + ข้อมูลติดต่อจากรายชื่อ) ✅ (2026-12-21):**

- `Client` (src/types/client.ts) มี `kycNextReview` และ `contact` เพิ่ม: โหมด http มาจาก `kycNextReviewDue`, `accountNo`, `phone` (E.164 → `displayPhone`),
  `email`, `lineId` ของ `/clients`; โหมด mock `clientsEndpoint` เติมจาก `kyc-data.json` และ `client-profiles` ครั้งเดียว (ค่าเท่าที่หน้าจอแสดงเดิมทุกตัว)
- KYC alert ทุกที่อ่านวันที่จาก `Client` ผ่าน `clientKycExpiry(client)` และ `kycExpiryLabel(expiry, t, locale)`: กระดิ่ง, คิว / จุดปฏิทินของ Dashboard,
  หน้า Reminders, การ์ด "KYC ครบกำหนด" ของ Client 360 (`getKycDueClients` คิดจากรายชื่อแทน `mockKYCData`), pill บนแถบหัวโปรไฟล์และแผงลูกค้า
- ข้อมูลติดต่อ (`ContactChips`, `ContactFields` ของ `HolderContact`) อ่าน `useClientContact(id)` จากรายชื่อ ไม่เรียก `/kyc` ทีละคนแล้ว; ลบ `useClientProfile`
- Docs: Decision log 2 แถว, Q-CL-20 (ไม่มี countdown บนแถบหัวเมื่อครบกำหนดเกิน 365 วัน), api-by-page 7 แถว
- Test: `fe-bff.wiring.test.ts` เทียบรายชื่อโหมด http กับ fixture รวม `kycNextReview` + `contact` และ countdown เท่ากับโหมด mock ทุกคน
- เทียบใน browser (แถบหัว 110001/110002/110006/110008, แผงลูกค้า 110005, การ์ด KYC ของ Client 360, Dashboard, กระดิ่ง, Reminders): ข้อความ KYC
  และข้อมูลติดต่อเหมือนโหมด mock ทุกตัว; ต่างกันเฉพาะตัวเลขกระดิ่งและเวลาของ order activity ซึ่งต่างกันเองระหว่างรอบรัน ไม่เกี่ยวกับรอบนี้
- ยังเหลือ (ไม่ใช่ Clients): แถว KYC ใน order requirements (`kycExpiry(clientId)`, Orders) และตาราง KYC ของ Compliance (`kycRecordsEndpoint`)
  ยังอ่าน fixture — ย้ายตอนทำ domain นั้น
- Clients ฝั่ง FE ครบทุกหน้าที่อยู่ในแผนแล้ว
- เฟส B ที่เหลือ: Notes/Calendar → Command Center → Insights (Notes ก่อน เพราะ Dashboard, Calendar และ Reminders ใช้ notes ร่วมกับ KYC alert ที่ต่อแล้ว)

**Notes/Calendar รอบ 1 (Notes CRUD) ✅ (2026-12-21):** แบ่ง Notes/Calendar เป็น รอบ 1 = Notes, รอบ 2 = Calendar feed (corporate actions, งานของโต๊ะ, วันหยุด)

- Mock upstream `src/server/be/mock/notes.ts`: `GET/POST /notes`, `PATCH/DELETE /notes/{noteId}` เก็บในหน่วยความจำต่อ IC เริ่มด้วยโน้ตตัวอย่างของโหมด mock;
  ตรวจ `NOTE_EMPTY` 422, `CLIENT_NOT_IN_BOOK` 403, `NOTE_NOT_FOUND` 404, ลบซ้ำ 204, `Idempotency-Key` ของการสร้าง, กรอง `clientId` / ช่วงวันเตือน
- BFF `src/server/bff/notes.ts` + route `src/app/api/v1/notes` และ `notes/[noteId]`: ส่งต่อ (รายการอ่านทุกหน้าถ้าไม่ส่ง `limit`; PATCH ส่งเป็น
  `application/merge-patch+json` — `src/server/be/http.ts` ใช้ `Content-Type` ที่ส่งมาแทน JSON)
- FE `src/features/notes/api/notes.api.ts`: `seedNotesEndpoint` (http: `GET /notes`), `createNoteRequest` / `updateNoteRequest` / `deleteNoteRequest`,
  `notePatch` (เฉพาะ field ที่เปลี่ยน); `reminderAt` ↔ `reminderDate` (09:00 น. เวลาไทย)
- `NotesProvider`: การเขียนของ browser วางทับรายการที่โหลด (`Overlay`) แสดงทันที; โหมด http `NoteSync` ส่งต่อตามลำดับต่อโน้ต (สร้าง → patch → ลบ)
  โน้ตที่สร้างในเครื่องคง id ในเครื่อง (จับคู่กับ id ของ Backend), โน้ตว่างไม่ส่ง, บันทึกพลาด → `reportError` แล้วโหลดรายการใหม่ (Q-NC-10)
- Spec ไม่เปลี่ยน; Decision log 5 แถว; requirement Q-NC-10 (UI ตอนบันทึกไม่สำเร็จ); api-by-page 2 แถว
- Test: `mock.contract.test.ts` (notes, 2 test) และ `src/server/testing/notes.wiring.test.ts` (รายการเท่ากับ seed ของโหมด mock, สร้าง/patch/ลบ ผ่าน BFF,
  `limit`, 422/403, ลำดับคำขอของ `NoteSync` และการจับคู่ id)
- เทียบใน browser: รายการ `/notes` และแท็บ Notes ของลูกค้าเหมือนโหมด mock; โหมด http พิมพ์โน้ตใหม่แล้ว reload ยังอยู่ (auto-save → `POST`); ไม่มี error ใน console
- รอบถัดไป: Notes/Calendar รอบ 2 (`/calendar/feed`: `marketFeed`, `holidaysByDay`)

**Notes/Calendar รอบ 2 (Calendar feed) ✅ (2026-12-21):**

- Mock upstream `src/server/be/mock/calendar.ts`: `GET /calendar/corporate-actions`, `/calendar/market-events`, `/market-holidays` สร้างจาก seed เดียวกับโหมด mock
  (`mock-market-feed`, id เดิม); ตรวจช่วง (วันที่, ≤ 400 วัน), กรอง `assetClass` / `clientId` / `market`, `clientIds` เฉพาะใน book
- BFF `src/server/bff/calendar.ts` + route `src/app/api/v1/calendar/feed`: 3 รายการพร้อมกัน (`settle`), ส่วนที่ล้มอยู่ใน `unavailable`; ช่วงผิด → 400 ที่ BFF
- FE `src/features/calendar/api/calendar.api.ts` (`calendarMonthEndpoint`) + `useMonthFeed(month)`: ขอทีละเดือนด้วยช่วง 6 สัปดาห์ของตาราง, action/งานเฉพาะเดือน,
  `ProductRef` → ลิงก์ catalog (4 ประเภท), UPPER_SNAKE → kebab-case, id วันหยุดจากวัน, วันหยุดวันละรายการ; `unavailable` → `reportError` (Q-NC-11)
- ผู้ใช้ที่ย้ายจาก `marketFeed()` / `holidaysByDay()` มาใช้ `useMonthFeed`: `CalendarView`, `CalendarRemindersTab` (3 เดือน), `CommandCenterView`
  (คิววันนี้ + ปฏิทินเล็ก), กระดิ่ง (`use-notification-feed`), `OverviewTab` และ `ClientRemindersTab` ของลูกค้า; `groupDayItems` / `buildQueue` /
  `remindersOnDay` / `remindersByDay` รับ feed เป็น argument; ลบ `buildDayQueue`, `buildMonthDots`, `DayDots` ที่ไม่มีใครใช้
- Spec ไม่เปลี่ยน; Decision log 7 แถว; requirement Q-NC-11 (UI ตอนข้อมูลตลาดบางส่วนโหลดไม่ได้); api-by-page 6 แถว
- Test: `mock.contract.test.ts` (calendar, 3 test) และ `src/server/testing/calendar.wiring.test.ts` (7 เดือนรวมข้ามปี เท่ากับโหมด mock ทุก action/งาน/วันหยุด,
  ช่วง 6 สัปดาห์, รูปตาม contract + กรองลูกค้า, 400, `unavailable`)
- เทียบใน browser (ปฏิทิน ธ.ค. 2569 + เลื่อนไป-กลับ 5 เดือน, `/reminders`, Dashboard คิววันนี้ + ปฏิทินเล็กเดือนถัดไป, กระดิ่ง, Overview และแท็บ Reminders
  ของ 110001/110003): ข้อความเหมือนโหมด mock ทุกหน้า; ต่างเฉพาะเวลาของ order activity ในกระดิ่ง และลำดับ Top Holdings ใน Overview
  (ข้อยกเว้นของ Clients รอบ 2) ซึ่งไม่เกี่ยวกับรอบนี้; ไม่มี error ใน console
- รอบถัดไป: Command Center

**Command Center รอบ 1 (Risk alerts + Call log ทั้ง book) ✅ (2026-12-21):**

- Mock upstream `src/server/be/mock/command-center.ts`: `GET /risk-alerts` (กรอง `category` / `severity`), `POST /risk-alerts/{alertId}/acknowledgements`
  (404 `ALERT_NOT_FOUND`, 422 `ALERT_NOT_DISMISSIBLE`, 400), `GET /call-logs` (`offset` + `page.total`, `limit` 10/25/50/100, กรอง `clientId`, 403 นอก book);
  alert ประทับเวลาใหม่ทุกคำขอ (`buildMockRiskAlerts`), Acknowledge เก็บในหน่วยความจำต่อ IC
- BFF `src/server/bff/command-center.ts` + route `/api/v1/risk-alerts`, `/risk-alerts/{alertId}/acknowledgements`, `/call-logs`: เติม `clientName` จาก `/clients`
  (join ไม่ได้ → `unavailable: ["clientNames"]`)
- FE `command-center.api.ts`: `riskAlertsEndpoint` (http), `acknowledgeRiskAlertRequest`, `bookCallLogEndpoint` (อ่านทุกหน้า `limit=100`) + `useBookCallLog`;
  `useRiskAlertRows` โหมด http ซ่อนทันทีแล้ว `POST` และอ่าน `acknowledgedAs` จาก Backend; `buildCallLog(calls, clients, isPrivate)` ใช้ใน Dashboard และ `/command-center/call-log`
- Spec ไม่เปลี่ยน; Decision log 7 แถว; requirement Q-CC-08 (UI ตอน Acknowledge ไม่สำเร็จ); api-by-page 5 แถว
- Test: `mock.contract.test.ts` (Command Center, 3 test) และ `src/server/testing/command-center.wiring.test.ts` (alert เท่ากับโหมด mock ทุกตัว,
  Acknowledge กลับมาเป็น ack id ของแถวนั้น, 422, รูปตาม contract + ชื่อ, name join ล้ม, call log เท่ากับโหมด mock ทุกแถว, offset/400)
- เทียบใน browser (Dashboard, `/command-center/call-log` หน้า 1–2, `/command-center/risk-alerts`, กด "รับทราบ" แล้ว reload และกลับ Dashboard):
  ข้อความเหมือนโหมด mock ทุกหน้า alert ที่รับทราบหายไปเหมือนกันทั้งสองโหมด (โหมด http ยังหายหลัง reload เพราะ Backend เก็บไว้); ต่างเฉพาะ "xx นาทีที่แล้ว"
  ของ alert เพราะโหมด mock ใน dev server ประทับเวลาตอนที่ module ฝั่ง server โหลด (เป็นมาก่อนรอบนี้) ไม่มี error ใน console
- รอบถัดไป: Insights (Next Best Actions ไม่อยู่ใน contract — Coming soon)

**Insights รอบ 1 (House View + หน้าบทความ) ✅ (2026-12-21):** แบ่ง Insights เป็น รอบ 1 = House View, รอบ 2 = Research + Insights กองทุน

- Spec 0.2.0 (ไม่ breaking): `StrategySection.imageUrl` / `Analyst.photoUrl` เป็น `uri-reference`; BFF `StrategyView.edition`
- Mock upstream `src/server/be/mock/insights.ts`: `GET /house-view-editions` (กรอง `period` / `category`, `limit` 1–52), `/house-view-editions/{id}`,
  `/house-view-strategies/{id}` (404 `CONTENT_NOT_FOUND`), `/analysts`; PDF ของฉบับ (`doc-hv-<editionId>`) ดาวน์โหลดได้จาก `documents.ts`
- BFF `src/server/bff/insights.ts` + route `/api/v1/insights/house-view-editions`, `/insights/strategies/{strategyId}` (aggregate: บทความ + นักวิเคราะห์ +
  สินค้า + ฉบับ, ส่วนที่ล้มอยู่ใน `unavailable`), `/insights/analysts`
- FE `insights.api.ts`: `houseViewStrategiesEndpoint` (http), `analystsEndpoint` (http), `insightArticleEndpoint` + `useInsightArticle` แทน
  `useInsightStrategy` + `getInsightDetail` + `getRelatedProducts` ในหน้าบทความ; การ์ดอ่าน `rationale`, ปุ่ม PDF ใช้ไฟล์ของฉบับ
- Docs: Decision log 8 แถว, Changelog 0.2.0, Q-IN-09 (วันที่ของบทความรายสัปดาห์), api-by-page 6 แถว
- Test: `mock.contract.test.ts` (Insights, 2 test) และ `src/server/testing/insights.wiring.test.ts` (รายการเท่ากับโหมด mock ทุกกลุ่ม, นักวิเคราะห์,
  บทความ 30 เรื่อง × 2 ภาษา, 404, รูปตาม contract, `unavailable`)
- เทียบใน browser (`/insights` House View, บทความ s1 / s5 (รายสัปดาห์) / s13 / s26 (มีกองทุน), `/en/insights/s1`, บทความที่ไม่มี): รายการ House View
  และหน้า not-found เหมือนโหมด mock ทุกตัวอักษร รูปในบทความโหลดเหมือนกัน; หน้าบทความต่างเฉพาะตามข้อยกเว้นที่บันทึกไว้: การ์ด structured แสดง tenor
  ของ term sheet ("12 เดือน") และ "กำลังดำเนินการสั่งซื้อ" จากยอดของ Orders, อายุคงเหลือของหุ้นกู้คิดจากวันครบกำหนด (ข้อยกเว้นของ Catalog),
  บรรทัดวันที่ของบทความรายสัปดาห์เป็นวันเผยแพร่ (Q-IN-09); ไม่มี error ใน console
- ยังเหลือ (ใช้ fixture): ชื่อบทความใน breadcrumb (`page-breadcrumbs`, แบบเดียวกับ Top Idea) และ `houseViewSpotlight` ใน `dashboard-data` (ไม่มีใครเรียกแล้ว)
- รอบถัดไป: Insights รอบ 2 (Research: รายงาน, หมวด, PDF, แท็บ Research หน้าหุ้น; Insights กองทุน)

**Insights รอบ 2 (Research + Insights กองทุน) ✅ (2026-12-21):** ไม่แก้ spec

- Mock upstream `insights.ts`: `GET /research-categories` (20 หมวดตามลำดับตัวกรอง, id เป็น slug), `/research-reports` (กรอง `categoryId` / `q` อย่างน้อย
  2 ตัว / `date` / `symbol`, cursor `limit` ≤ 200, 400 เมื่อค่าผิด), `/fund-insights` (การ์ด 80 ใบ offset `limit` 1–50); PDF รายงาน `doc-rr-<id>` ใน `documents.ts`
- BFF ส่งต่อตรง: route `/api/v1/insights/research-categories`, `/insights/research-reports`, `/insights/fund-insights`
- FE: `researchFeedEndpoint` (http) อ่านรายงานทุกหน้า + หมวด + นักวิเคราะห์ ฟีดมี `categories` แทน `RESEARCH_CATS` ที่ hard-code ใน `Research.tsx`
  (ย้ายรายชื่อไป `RESEARCH_CATEGORY_NAMES`), ลิงก์ PDF ใช้ `item.pdfHref ?? RESEARCH_PDF_URL` ทั้งแท็บ Research และแท็บ Research หน้าหุ้น;
  `fund-insights.api.ts` ใหม่: `mutualFundInsightsEndpoint` (http) และ `fundInsightStrategyIdsEndpoint` + `useFundInsightStrategyIds` แทน
  `findMutualFundInsightByDetailId` ในหน้าบทความ (รอโหลดก่อนแสดง); แถบ Insights ในแท็บ Mutual Fund อ่านหน้าแรกของรายการ (`useMutualFundInsights(1)`)
- Docs: Decision log 9 แถว, Q-IN-10 (แถบ Insights กองทุนแสดงอะไร), api-by-page 6 แถว
- Test: `mock.contract.test.ts` (Research และ fund insights, 2 test) และ `src/server/testing/insights-research.wiring.test.ts` (ฟีดเท่ากับโหมด mock
  ทุกรายงานยกเว้น `pdfHref`, หมวด, นักวิเคราะห์, รูปแบบ BFF + 400, หน้า 1/2/5/10/11 ของ Insights กองทุน, id บทความกองทุน); `npm run check` ผ่าน (274 test)
- เทียบใน browser (แท็บ Research: หน้าแรก, บทวิเคราะห์ทั้งหมด, หมวดบทวิเคราะห์หุ้นรายตัว, Wealth Compass, ค้นหา "bdms"; `/product-catalog/stock/BDMS?tab=research`;
  แท็บ Mutual Fund; หน้า Insights กองทุนหน้า 1–2; บทความ s26 / s1): ข้อความเหมือนโหมด mock ทุกตัวอักษร ต่างเฉพาะ: ลิงก์ PDF ชี้ไฟล์ของแต่ละรายงาน
  (เปิดได้จริง 200 `application/pdf` inline, id ที่ไม่มีได้ 404), รายการ top performers ในแท็บ Mutual Fund เรียงตามผลตอบแทน (ข้อยกเว้น Catalog 2026-12-18),
  tenor ของการ์ด structured/หุ้นกู้ในบทความ (ข้อยกเว้น Catalog เดิม); ไม่มี error ใน console
- ยังเหลือ (ใช้ fixture): breadcrumb ของบทความ, `houseViewSpotlight` (เหมือนรอบ 1); ปุ่ม "ดู PDF ฉบับเต็ม" ในหน้าบทความยังไม่ทำงาน (เป็นมาก่อน — ทำแล้ว 2026-12-21)
- รอบถัดไป: ทุกโดเมนในข้อ 14 มีรอบ http แล้ว ที่เหลือคือข้อ 18 (ปุ่ม/ตัวกรองที่ยังไม่ทำงาน), 19 (บั๊ก UI กองทุน), 21 หรือเริ่ม 3.2 กับ Backend

**ข้อ 19 บั๊ก UI กองทุน (2026-12-21):** แก้ sublabel ค่าธรรมเนียม (`backEndFee`, `managementFeeType` ในพจนานุกรม th/en, `OverviewContent.tsx`)
ตรวจบน dev server: "ซื้อ (Front-end Fee) · ขาย (Back-end Fee) · จัดการ (Management Fee)"; tax planner แก้แล้วในโหมด http (Catalog);
การ์ดกองทุน = ผลตอบแทน 1 ปี (Q-PC-10 ตอบแล้ว 2026-12-22) ข้อ 18 ทุกรายการยังรอ design/endpoint (จงใจไม่ใส่ใน contract) ข้อ 21 ลบหน้าแล้ว (ผู้ใช้เลือก)

**งานที่ติดคำตอบจากคนอื่น — ผู้ใช้ตัดสินใจ (2026-12-22):**

- SSE: รัน BFF instance เดียวไปก่อน ไม่ใส่ Redis (Decision log ของ Orders) Q-OR-16 ยังรอ DevOps
- ตัวกรองหน้า Top Idea / Investment Solution: ซ่อนต่อจนกว่าจะมี design (requirement Out of scope)
- เพดานลดหย่อนภาษี: `TAX_SAVING_RULES` ใน `mutual-fund-data.ts` ตามกฎหมายปีภาษี 2026 ใช้ทั้งโหมด mock (FE) และ mock upstream
  หน้า tax planner โหมด mock จึงจำกัด "ลงทุนได้สูงสุด" ด้วยเพดานบาท (เดิม 30% ไม่มีเพดาน) Q-PC-12 ยังรอ Compliance
- ไม่ทำ Confluence และ Jira (ข้อ 4–5) ตามที่ผู้ใช้สั่ง

**คำถาม UX 7 ข้อ — ผู้ใช้ตอบ (2026-12-22):** ปิดใน requirement แล้ว (สถานะ Closed)

- Q-CL-16: ฟอร์ม `EXPIRED` = "ยังไม่ทำ" (`client-kyc.api.ts`)
- Q-CL-17: สีจุดของ activity เป็นของ FE (ไม่แก้โค้ด)
- Q-CL-19: `maskAccountNo` ใน `client-assets.api.ts` ปิดเลขบัญชีในโหมด http (`11***122`) แบบเดียวกับ fixture
- Q-CL-20: Upstream `ClientSummary.kycNextReviewDue` (Clients 0.4.0) BFF รายชื่อลูกค้าไม่เรียก `/kyc-reviews/due` แล้ว
- Q-CC-08: `acknowledge` คืน `Promise<boolean>`; `useRiskCta().acknowledgeOrTell` แสดง toast + ลองใหม่ (การ์ดและหน้า Risk alerts)
- Q-NC-10: `NotesProvider` ไม่ล้างการแก้ไขเมื่อบันทึกพลาด แสดง toast + ลองใหม่ (`NoteSyncFailure.retry` ส่งคำขอเดิม)
- Q-NC-11: `CalendarFeedNotice` บนหน้าปฏิทินและปฏิทินของ Dashboard (`MonthFeed.unavailable`, feed ล้ม หรือข้อมูลเก่า)
- โหมด mock: หน้าจอเหมือนเดิม (ไม่มีส่วนที่ล้ม เลขบัญชีปิดอยู่แล้ว) ยกเว้นฟอร์ม `EXPIRED` ซึ่งไม่มีใน fixture

**กลุ่ม 1 รอบ 1 — เก็บตกโหมด http ✅ (2026-12-21):**

- Breadcrumb: หน้า detail จำชื่อตัวเองหลังโหลดข้อมูล (`src/features/shell/lib/page-titles.ts`, `useRememberPageTitle`) โหมด http breadcrumb อ่านชื่อนั้น
  ทั้งขั้นปัจจุบันและขั้นก่อนหน้าใน trail ถ้ายังไม่โหลดแสดงชื่อกลาง (`fallback`) ไม่ใช้ชื่อจาก fixture อีก โหมด mock อ่าน fixture เหมือนเดิม
  หน้าที่จำชื่อ: บทความ, structured, Top Idea, Investment Solution, หุ้นกู้/บริษัท, Global bond issuer, Thai structured, กองทุน, หุ้น/ดัชนี/sector, Recommended group
  (แคมเปญยังอ่าน fixture เพราะ Promotion ยังไม่อยู่ใน contract)
- เลขบัญชี/ชื่อไทยบนหน้าจอ Orders (`accountIdentitiesEndpoint`) โหมด http อ่าน `/clients` (Decision log ของ Clients)
- เวลา "อัปเดต" ของตาราง Recommended แท็บ Global Bond โหมด http = `updatedAt` ล่าสุดของ issuer (Decision log ของ Catalog)
- แถว KYC ใน order requirements: โหมด http มาจาก `GET /order-readiness` อยู่แล้ว (fixture ใช้เฉพาะโหมด mock) — ไม่ต้องแก้
- ลบ `houseViewSpotlight` (ไม่มีใครเรียก); ข้อ 11–14 ทำเครื่องหมาย ✅
- Test: `page-breadcrumbs.test.ts` (3), account identities ใน `clients-kyc.wiring.test.ts`, recommended issuers ใน `catalog-bonds.wiring.test.ts`; `npm run check` ผ่าน (278 test)
- เทียบใน browser สองโหมด (คลิกเข้าบทความ, หุ้นกู้ → บริษัท, Top Idea, Investment Solution, Global bond, กองทุน, เปิดหน้า detail ตรง ๆ, แท็บ Global Bond, Order Management):
  breadcrumb ทุกขั้นเหมือนกัน เวลาและเลขบัญชีเหมือนกัน
- ยังเหลือในกลุ่ม 1: `bookable-products` ของ Orders และ `TOP_PICKS` (ค้นหา/สินค้ายอดนิยม/related products ฝั่ง fixture)

**กลุ่ม 1 รอบ 2 — สินค้าที่ Order Management จองได้ ✅ (2026-12-21):**

- `src/features/orders/api/bookable-products.api.ts`: `bookableProductEndpoint` (สินค้าตาม id) และ `bookableProductsEndpoint` (สินค้าทั้ง desk)
  โหมด http อ่าน endpoint ของ Catalog ตาม desk (structured / Thai structured / fixed income / global bond) แล้วแปลงด้วย converter ตัวเดียวกับ fixture
  Global Bond ใช้ `bookableGlobalBondsEndpoint` ใหม่ใน `bonds.api.ts` (issuer list + bond list จับคู่ด้วย `issuerId`)
- Hook `src/features/orders/hooks/use-bookable-products.ts`: `useBookableProduct`, `useBookableShelves(enabled)`, `canOpenReceipt`
  - picker "สร้าง Order" (`CreateOrderButton`): โหมด http โหลดสินค้าทุก desk ตอนเปิด dialog ระหว่างโหลดแสดง "กำลังโหลด…" และกดเลือก desk ไม่ได้
  - ใบรายการ (`RecordReceipts`): อ่านสินค้าผ่าน hook ถ้าสินค้าไม่อยู่ใน catalogue แล้ว ปิดใบและแจ้ง `notFoundProduct` (โหมด mock แจ้งตอนคลิกเหมือนเดิม)
  - `OrderRecordsTable` / `AllOrdersPanel`: เช็กว่าเปิดแถวได้ด้วย `canOpenReceipt` (Decision log ของ Orders)
- `TOP_PICKS`: ตรวจแล้วใช้เฉพาะโหมด mock (ค้นหา, สินค้ายอดนิยม, related products ของหุ้น/บทความ, house view มีทาง http ของตัวเองแล้ว) — ไม่ต้องแก้
- Test: `src/server/testing/orders-bookable.wiring.test.ts` (ทุก desk เทียบ fixture ทั้งลำดับและทีละสินค้า + หาตาม id)
  ยกเว้น field ที่ Catalog โหมด http เขียนต่างอยู่แล้ว (Global Structured: tenor, request size, confirmed, underlying names/sectors; Fixed Income: tenor)
  `npm run check` ผ่าน (283 test)
- เทียบใน browser สองโหมด: picker ทุก desk (จำนวนและรายการ) และใบรายการจาก Order Management (trade, booking Global Structured, คำสั่งซื้อ Global Bond) เหมือนกัน
- กลุ่ม 1 ครบแล้ว

**ปุ่ม "ดู PDF ฉบับเต็ม" ในหน้าบทความ ✅ (2026-12-21):**

- ปุ่มเดิมเป็น `onClick={() => {}}` ตอนนี้ดาวน์โหลด PDF ของฉบับที่บทความอยู่ (บทความไม่มี PDF ของตัวเอง ฉบับละหนึ่ง PDF ตาม R-IN-01)
- Contract Insights BFF 0.3.0: `StrategyView.edition.pdf` (`DocumentRef`, required) BFF ส่งต่อ `pdf` ของ upstream edition
- FE: `src/features/insights/lib/house-view-pdf.ts` (`downloadEditionPdf`) ใช้ร่วมกับปุ่ม "Download PDF" ที่หัวกลุ่ม โหมด http ไป `/api/v1/documents/{documentId}`
  โหมด mock ไฟล์ตัวอย่าง ชื่อไฟล์เดียวกับหัวกลุ่ม (หน้าจอไม่เปลี่ยน)
- Test: `insights.wiring.test.ts` ทุกบทความ PDF ตรงกับของฉบับในรายการ + shape ของ `edition`

11. ✅ (เฟส A 2026-12-15) **BFF จริง** เป็น Next.js Route Handlers (Next.js 16.2.6: อ่าน `node_modules/next/dist/docs/` ก่อนเขียน)
    เริ่มจาก `/api/v1/session` และ `/api/v1/clients`
12. ✅ (เฟส A) **Webhook receiver** `POST /api/v1/webhooks/backend`:
    - ตรวจ HMAC
    - dedupe ด้วย `eventId`
    - เทียบ `resource.version`
13. ✅ (เฟส A; รัน instance เดียวไปก่อน ผู้ใช้เลือก 2026-12-22 — Redis เมื่อจะ scale, Q-OR-16) **SSE** `GET /api/v1/events`:
    - heartbeat
    - replay ด้วย `Last-Event-ID`
    - `resync`
    - Redis pub/sub ถ้ามีหลาย instance (Q-OR-16)
14. ✅ (2026-12-21 ทุกโดเมนใน contract) **สลับ FE จาก mock ไปเรียก BFF** ทีละโดเมน:
    - `orders-context.tsx` (`placeOrder`, `cancelBooking`, `sendRequirementRequest`, `sendProposal`)
    - `clientsEndpoint`
    - `catalog.api.ts`
    - ฯลฯ

    ดู "แทนที่ใน FE" ในตาราง BFF ของแต่ละ contract

### 3.5 ปัญหาฝั่ง FE ที่เจอตอนตรวจ (ไม่ใช่ช่องโหว่ของ spec แต่ต้องแก้ตอนต่อ API)

15. ✅ (รอบ 5) **Thai structured:**
    - route `/thai-structured/[theme]` หาสินค้าจากธีม และ Orders ใช้ id ปลอม `thai-<theme>` ต้องเปลี่ยนเป็น `productId`
    - ขั้นต่ำและ notional เป็นค่าคงที่ใน `thai-structured-data.ts` ให้ใช้ `minTicket`/`targetAmount` จาก Orders แทน
16. ✅ (รอบ 5) **Global bond:** `GB_MIN_TICKET`/`globalBondQuotaUsd` เป็นค่าที่ FE คิดเอง ให้ใช้ `OrderBookCard` แทน
17. ✅ (Catalog รอบ 2) **Top Idea:** route ตรวจกับชุด 5 sector คงที่ และรูปการ์ดผูกกับ sector ถ้า Backend ส่ง `ideaId` ใหม่มาจะขึ้น not found
    และ `TopIdea` ยังไม่มีรูป
18. ✅ (2026-12-21) **ปุ่มหรือตัวกรองที่ยังไม่ทำงาน** (ผู้ใช้เลือกทางของแต่ละข้อ, Decision log ของ Catalog 0.7.0):
    - ตัวกรอง DR/ETF: `issuerId` / `country` หลายค่า (ISO) + `facets` ตัวเลือกจาก API ในโหมด http ค่าเริ่มต้นไม่เลือกอะไร
    - แท็บช่วงเวลาของกองทุน: การ์ดแสดงผลตอบแทนตามช่วงและเรียงใหม่ (`FundSummary.periodReturns`)
    - แถว prospectus: เปิด `PROSPECTUS` จาก `FundDetail.documents`
    - ✅ (Catalog รอบ 5b) ปุ่ม Factsheet/Term Sheet ของ Global bond: ดาวน์โหลดจาก `documents` ในโหมด http
    - ปุ่มตัวกรองของ Top Idea / Investment Solution: ซ่อนไว้จนกว่าจะมี design
19. ✅ (2026-12-22) **บั๊ก UI กองทุน:**
    - ✅ (2026-12-22) `%` บนการ์ดคือผลตอบแทน 1 ปีตามหัวข้อ "1-year performance" (Q-PC-10 ผู้ใช้ตอบ, R-PC-05) ไม่แก้ UI
      แก้ fixture `mutual-funds.json`: `changePct` ของ 8 กองเป็นตัวเลขแบบ 1 ปี, `changeAbs` ของ 3 กองเป็นค่ารายวัน, UGISFX-N 1Y ในหน้ารายละเอียด = +6.47%
    - ✅ (2026-12-21) sublabel ค่าธรรมเนียมเป็น "(Front-end Fee)" ทั้งสามตัว: ขาย = "(Back-end Fee)", จัดการ = "(Management Fee)" ทั้งสองโหมด
      (แก้บั๊กโดยตั้งใจ หน้ารายละเอียดกองทุนจึงต่างจากเดิมแค่สองบรรทัดนี้)
    - ✅ (Catalog รอบ http กองทุน) tax planner hard-code 30% และใช้กองทุนชุดเดียวกันทุกประเภท: โหมด http ใช้ `/catalog/tax-saving-rules`
      และ `/catalog/funds?taxSavingType=` แยกตามประเภทแล้ว
      (2026-12-22) ทั้งสองโหมดใช้ `TAX_SAVING_RULES` ตามกฎหมายปีภาษี 2026 รอ Compliance ยืนยัน (Q-PC-12)
20. ✅ (Catalog รอบ 5b) `PackageFilesModal` ยังเป็น `alert()`: ให้ต่อกับ `GET /api/v1/documents/package`
21. ✅ (2026-12-21) `/orders/client/[clientId]` ไม่มีลิงก์ไปถึง จึงไม่ได้ใส่ใน contract: ผู้ใช้เลือกลบ — ลบ route, `ClientOrdersDetail`,
    `clientOrdersHref` และคำแปล `orders.clientPage` (th/en) แล้ว

### 3.6 Mock Backend — ทำงานครบลูปก่อนมี Backend จริง (เริ่ม 2026-12-23)

ผู้ใช้ต้องการให้ทุกอย่างทำงานเหมือนของจริง แค่ยังไม่มี API จริง และเมื่อ API จริงมาให้เปลี่ยนไปใช้ได้ทันที คู่มือ: `docs/mock-backend.md`

22. ✅ (2026-12-23) **ขั้น 1 — Mock Backend ผ่าน HTTP + Mock DB:**
    - `/mock-be/v1/...` (`src/app/mock-be`, `src/server/be/mock/gateway.ts`) เสิร์ฟ mock upstream เดิมผ่าน HTTP เปิดด้วย `MOCK_BE_ENABLED=true`
      BFF ชี้มาได้ด้วย `UPSTREAM_MODE=http` + `UPSTREAM_BASE_URL=http://localhost:3000/mock-be/v1` (โค้ดชุดเดียวกับที่จะเรียก Backend จริง)
    - Mock DB `src/server/be/mock/db.ts`: ตาราง `notes`, `orders`, `risk-alert-acks`, `auth-tokens` เขียนลง `MOCK_DB_DIR` หลังทุกการเปลี่ยน
      หลัง restart งานของ back office ที่ค้างเริ่มต่อ · `POST /mock-be/reset` กลับเป็นค่าตั้งต้น
    - webhook ของ mock ส่งเป็น HTTP POST ที่เซ็น HMAC เมื่อตั้ง `MOCK_BE_WEBHOOK_URL` (ไม่ตั้ง = ส่งเข้า BFF ใน process เหมือนเดิม)
    - proxy ภาษา (`src/proxy.ts`) ยกเว้น `/mock-be`
    - Test: `src/server/be/mock/gateway.test.ts` (8) · ลองจริงบน `next start` port 3100: login ผ่าน BFF, สร้างโน้ต, SSE ได้ event จาก webhook HTTP,
      restart แล้วโน้ตและ requirement request ยังอยู่, reset แล้วกลับเป็นค่าตั้งต้น
23. ✅ (2026-12-23) **ขั้น 2 — Swagger ยิง mock ได้ + dev ครบลูปเป็นค่าเริ่มต้น:**
    - Upstream spec มี server `/mock-be/v1` (ตัวแรก) Authorize ด้วย token คงที่ `mock-token` (`MOCK_DEV_TOKEN` ใน `mock/auth.ts`, ใช้ได้เฉพาะ mock)
      บน Vercel ยังไม่เปิด `MOCK_BE_ENABLED` ปุ่ม Try it out ที่นั่นจึงได้ 404
    - `.env.development` (commit แล้ว, `next dev` อ่านเท่านั้น) ตั้งครบลูป: FE `http` → BFF → HTTP → `/mock-be/v1` → `.mock-db/` + webhook HTTP
      `next build`/`start`/Vercel/test ไม่อ่านไฟล์นี้ (production ยังเป็นโหมด `mock` ของ FE)
    - ยังไม่ได้ลบโหมด mock ของ FE: ต้องรอขั้น 3 ก่อน เพราะ Vercel ยังใช้โหมดนี้ (ดูข้อ 25)
24. **ขั้น 3 (ยังไม่ทำ) — Mock Backend บน Vercel ที่ข้อมูลไม่หาย:** แผนละเอียดอยู่ใน "แผนขั้น 3–4" ข้างล่าง
25. **ขั้น 4 (ยังไม่ทำ, รอผู้ใช้ตัดสินใจ) — เลิกใช้โหมด mock ของ FE:** แผนอยู่ข้างล่างเช่นกัน ทำหลังขั้น 3 เท่านั้น

#### แผนขั้น 3–4 (เขียน 2026-12-23 สำหรับทำต่อบนเครื่องอื่น)

**สถานะตอนเขียน:** ขั้น 1–2 เสร็จแล้ว `npm run check` ผ่าน (294 test) ดูว่าขั้น 1–2 ถูก commit แล้วหรือยังด้วย `git log` (ถ้ายังอยู่ในเครื่องเดิม ต้อง commit + push ก่อน)
เริ่มงานบนเครื่องใหม่: `git pull` → `npm install` → `npm run dev` (ครบลูปอยู่แล้ว) → อ่าน `docs/mock-backend.md`

**ปัญหาที่ขั้น 3 ต้องแก้** (ทุกอย่างตอนนี้อยู่ใน memory ของ process เดียว ซึ่งบน Vercel ใช้ไม่ได้):

| ของที่อยู่ใน memory                                               | ไฟล์                                          | ผลบน Vercel ถ้าไม่แก้                                                            |
| ------------------------------------------------------------- | -------------------------------------------- | ----------------------------------------------------------------------------- |
| Mock DB (`notes`, `orders`, `risk-alert-acks`, `auth-tokens`) | `src/server/be/mock/db.ts`                   | ข้อมูลหายเมื่อ instance ใหม่ขึ้น, คนละ instance เห็นคนละชุด (เขียนไฟล์ถาวรไม่ได้)          |
| Session store ของ BFF                                         | `src/server/bff/session.ts` (`SessionStore`) | login หลุดเมื่อ request ไปตก instance อื่น                                         |
| Event bus + replay ของ SSE                                    | `src/server/events/bus.ts` (`EventBus`)      | event จาก webhook ไม่ไปถึง browser ที่ต่อ SSE อยู่กับ instance อื่น                     |
| Webhook dedupe (`WebhookInbox`)                               | `src/server/events/webhook.ts`               | กันรับซ้ำได้แค่ใน instance เดียว (ไม่ร้ายแรง)                                         |
| Timer ของ back office (`later()` / `setTimeout`)              | `src/server/be/mock/orders-state.ts`         | function จบหลังตอบ request แล้ว timer อาจไม่ทำงาน คำสั่งซื้อค้างสถานะ SENT/PROCESSING |

**ขั้นตอนขั้น 3** (หยุดให้ผู้ใช้ review หลังแต่ละข้อ):

1. **ถามผู้ใช้ก่อน (Plan mode):**
   - เพิ่ม Upstash Redis จาก Vercel Marketplace เข้าโปรเจกต์ `agent-portal-test` ไหม (ต้องให้ผู้ใช้กดเพิ่ม integration เอง หรืออนุญาตให้ใช้ `vercel integration`)
   - จะเปิด Mock Backend บน Vercel ไหน: production (`yuanta-agent-portal.vercel.app`, เปิดให้ทุกคนที่มีลิงก์เขียนข้อมูลปลอมได้) หรือ Preview อย่างเดียว
     (แนะนำ: Preview หรือ environment แยก ตาม best practice ข้อ 7 ที่คุยไว้)
   - ต้องมีรหัสกันคนนอกยิง `/mock-be` ไหม (เช่น header `X-Mock-Key`) — ถ้ามี ปุ่ม Try it out ต้องใส่ค่าเอง
2. **ที่เก็บแบบ async ใน Mock DB:** ตอนนี้ `mockTable()` คืนค่าแบบ sync ให้คงไว้ แล้วเพิ่ม
   - `hydrateMockDb()` (async) อ่านทุกตารางจาก Redis ก่อน dispatch ใน `mockUpstream()` (`src/server/be/mock/index.ts`)
   - `flushMockDb()` เป็น async เขียนกลับหลัง request ที่ไม่ใช่ GET (และหลังงานตามเวลาในข้อ 3)
   - เลือก backend ด้วย env: `MOCK_DB_DIR` = ไฟล์ (เหมือนเดิม) · `KV_REST_API_URL`/`KV_REST_API_TOKEN` (ชื่อที่ integration ตั้งให้ — ตรวจชื่อจริงตอนติดตั้ง) = Redis · ไม่มีทั้งสอง = memory
   - เขียนชนกันระหว่าง instance: เก็บ `version` ต่อตาราง ถ้าตอน flush version ใน Redis ใหม่กว่า ให้อ่านใหม่แล้วทำ request นั้นซ้ำ หรือยอมรับ last-write-wins (demo) — ถามผู้ใช้
   - serializer เดิม (`$map`/`$set`) ใช้ต่อได้ เก็บเป็น 1 key ต่อตาราง เช่น `mockdb:<ชื่อตาราง>`
3. **เลิกใช้ `setTimeout` ของ back office:** เปลี่ยน `later(fn, ms)` เป็น "งานที่ถึงเวลา" เก็บใน `orders` table
   (`jobs: { kind: "pickup" | "answer" | "collect" | "requirement"; id; dueAt }[]`) แล้วเรียก `runDueJobs(now)` ตอนต้นทุก request ของ mock
   - BFF poll ทุก 60 วิอยู่แล้ว งานจึงเดินต่อเมื่อมีคนเปิดหน้าจอ (ไม่ต้องมี cron; Vercel Hobby ตั้ง cron ได้วันละครั้งเท่านั้น)
   - `resumeBackOffice()` ที่เพิ่มในขั้น 1 จะไม่จำเป็นแล้ว ลบได้
   - test ที่ใช้ fake timer (`order-activities`, `order-writes`, `orders-bookable`, `catalog-bonds` ใน `src/server/testing/*.wiring.test.ts`) ต้องเปลี่ยนเป็นเลื่อนเวลาแล้วเรียก request
4. **Session store บน Redis:** เพิ่ม `RedisSessionStore implements SessionStore` (มี interface รอไว้แล้ว) ใช้ TTL ของ Redis แทนการกวาดเอง
   เลือกด้วย env เดียวกับข้อ 2
5. **Event bus ข้าม instance:** ใช้ Redis Stream (`XADD` ตอน publish, SSE อ่านด้วย `XREAD`/`XRANGE` แบบ poll ทุก 1–2 วิ) แทน pub/sub
   เพราะ Upstash ผ่าน REST ทำ subscribe ค้างไว้ไม่สะดวก — ตรวจ docs ของ Upstash ตอนทำ `Last-Event-ID` replay ใช้ id ของ stream ได้เลย
   SSE บน Vercel ต่อได้ไม่เกินเวลาสูงสุดของ function (ค่าเริ่มต้น 300 วิ) browser ต่อใหม่เองอยู่แล้ว (`EventSource`)
   ปิดข้อ Q-OR-16 ได้หลังทำข้อนี้
6. **Webhook dedupe:** เก็บ `eventId` ใน Redis ด้วย `SET NX EX 86400`
7. **Env บน Vercel** (ถามผู้ใช้ก่อนตั้ง — มีผลกับ production ทันทีที่ deploy):
   `NEXT_PUBLIC_API_MODE=http`, `NEXT_PUBLIC_API_BASE_URL=/api/v1`, `UPSTREAM_MODE=http`,
   `UPSTREAM_BASE_URL=https://<โดเมน>/mock-be/v1`, `MOCK_BE_ENABLED=true`, `WEBHOOK_SECRETS=<สุ่มใหม่>`,
   `MOCK_BE_WEBHOOK_URL=https://<โดเมน>/api/v1/webhooks/backend` (`NEXT_PUBLIC_*` ต้อง build ใหม่ถึงมีผล)
   ระวัง: URL แบบต่อ deployment ของ Vercel ถูกป้องกัน (302) ให้ใช้โดเมน alias
8. **ตรวจ:** `npm run check` · local ด้วย Redis จริงหรือ Upstash ตัว dev · deploy แล้วเปิดสองแท็บ/สองเครื่อง
   login, จองแล้วรอ back office ตอบ (ได้ SSE), restart deployment แล้วข้อมูลยังอยู่, `POST /mock-be/reset`
9. Docs: `docs/mock-backend.md` (หัวข้อ Vercel), `.env.example`, `architecture.md` ตาราง in-memory (§ที่พูดถึง Q-OR-16), Decision log ของ Orders (Q-OR-16), HANDOFF

**ขั้นตอนขั้น 4 — เลิกใช้โหมด mock ของ FE** (ทำหลังขั้น 3 และเมื่อผู้ใช้ยืนยัน):

1. ถามผู้ใช้ (Plan mode): ยอมเสีย "หน้าจอเหมือน fixture ทุกพิกเซล" ไหม (ตอนนี้โหมด http ต่างจาก mock ตาม Decision log ของแต่ละโดเมน)
   และจะลบทั้งหมดในรอบเดียวหรือทีละโดเมน (แนะนำ: ทีละโดเมน หยุด review ทุกรอบ)
2. ทีละโดเมน: ลบ `mock` ใน `defineEndpoint` / mutation ของ FE (`src/features/*/api/*.api.ts`) และ store ฝั่ง FE ที่จำลอง backend
   (เช่น timer ใน `orders-context.tsx` ที่ยังเหลือ) ให้ทุก endpoint มีแต่ `http`
3. `src/mocks` ยังเก็บไว้ เพราะเป็นข้อมูลตั้งต้นของ Mock Backend — ห้ามลบ
4. `NEXT_PUBLIC_API_MODE` เหลือค่าเดียวแล้วลบออก, ลบ `NEXT_PUBLIC_API_MODE` ออกจาก `.env.development` / `.env.example` / Vercel,
   `scripts/check-client-bundle.mjs` ตรวจว่าไม่มีข้อมูล mock หลุดเข้า bundle ของ browser
5. test แบบ wiring (`src/server/testing/*.wiring.test.ts`) ที่เทียบกับ fixture ยังใช้ได้ (เทียบผล BFF กับ fixture) แต่ test ของโหมด mock ใน FE ต้องลบ
6. ตรวจใน browser ทุกหน้า (เมนูทั้งหมด) แล้ว `npm run check`

**ห้ามลืม:** ทุกข้อข้างบนอยู่ใต้ "กติกาที่ต้องยึด" (§4): ไม่ commit/push ถ้าผู้ใช้ไม่สั่ง, ถามก่อนทุกครั้งที่จะเปลี่ยนอะไรบน Vercel production

## 4. กติกาที่ต้องยึด (ผู้ใช้สั่งไว้)

- **ใส่เฉพาะสิ่งที่ UI แสดงหรือทำจริง** ไม่ใส่:
  - ปุ่มที่ไม่ทำงาน
  - `alert()`
  - ของที่ขึ้นว่า coming soon
  - หน้าที่ไม่มีทางเข้า
  - ตัวอย่างที่เคยถูกสั่งเอาออก: แท็บ 9-box
- เอกสาร (requirement/contract) เป็นภาษาไทย ใช้ศัพท์เทคนิคภาษาอังกฤษ ส่วนข้อความใน OpenAPI เป็นภาษาอังกฤษ
  ยกเว้น `description` ของ field/parameter/header ที่ต้องมี **ภาษาอังกฤษ + ภาษาไทย** (conventions §2, lint บังคับ)
- มี 2 contract:
  - **Upstream** (BE → BFF): ใช้ `Money` เป็น decimal string, path `/v1/...`
  - **BFF** (BFF → FE): ใช้ number ลงท้าย `Thb`, path `/api/v1/...`, cookie `ic_session`, aggregate ต้องมี `unavailable[]`
- Order/การจองจากระบบ BE ใช้ **webhook** (BE → BFF) แล้ว BFF ส่งต่อด้วย **SSE** และใช้ poll 60 วิเป็นทางสำรอง
- `bff/paths/catalog.yaml` เป็นสำเนาของ `upstream/paths/catalog.yaml` ที่ส่งผ่านตรง ๆ ถ้าแก้ param ต้องแก้**ทั้งสองไฟล์**
- `oneOf` ที่มี discriminator ต้อง `$ref` ไปที่ schema ที่มีชื่อ และใส่ `mapping` ด้วย
- ทุก operation ต้องมีตัวอย่าง JSON และตัวอย่างต้องตรงกับ schema (lint บังคับ)
- หลังแก้ทุกครั้งให้รัน:
  ```
  npx prettier --write "docs/api/**/*.{md,yaml}"
  npm run api:lint
  npm run api:bundle
  ```
- **ข้อความใน Swagger ไม่อ้างเอกสารใน repo** (ผู้ใช้สั่ง 2026-12-23): ห้ามเขียน `conventions.md`, `conventions §N`, `requirements/` หรือ "Contract page"
  ใน `description` ให้เขียนกติกาที่ต้องรู้ลงไปตรง ๆ (comment `#` ใน YAML อ้างได้ เพราะไม่แสดงใน Swagger)
- **ข้อมูลที่ mock backend เขียนได้ต้องอยู่ใน Mock DB** (`mockTable` ใน `src/server/be/mock/db.ts`) ห้ามเก็บในตัวแปรระดับ module
- **Auth ไม่อยู่ใน spec** (ผู้ใช้สั่ง 2026-12-23): login/token/logout/reset ใช้ระบบกลางของ Dev ห้ามเพิ่มกลับเข้า Swagger
  โค้ด login ของ Portal ใช้ type ใน `src/server/bff/sign-in-types.ts` จนกว่าจะรู้วิธีของระบบกลาง (Q-AU-08)
- ทุกการตัดสินใจลงใน Decision log ของ contract ทุกการเปลี่ยน spec ลง Changelog ทุก error code ใหม่ลงใน `conventions.md`
- **ห้าม:**
  - commit ถ้าผู้ใช้ไม่ได้สั่ง
  - อัปโหลด spec ขึ้นบริการภายนอก (เช่น editor.swagger.io)
  - ~~เปิด Swagger ใน production~~ — เปิดแล้ว 2026-12-22 ตามที่ผู้ใช้สั่ง (`API_DOCS_ENABLED=true` บน Vercel production) เพื่อส่ง `/api-docs` ให้ Backend
  - ปิด process ที่ไม่ได้เปิดเอง (dev server ของผู้ใช้อยู่ที่ port 3000 ให้ใช้แบบอ่านอย่างเดียว)

## ภาคผนวก A — สคริปต์เช็คว่าทุก operation มีตัวอย่าง

สคริปต์ช่วยเดิมอยู่ใน temp ของอีกเครื่อง จึงไม่ตามมา ให้บันทึกโค้ดข้างล่างเป็นไฟล์ `.mjs` นอก repo
แล้วรันจาก root ของ repo หลัง `npm run api:bundle`

```js
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(process.cwd() + "/package.json");
const yaml = require("js-yaml");
for (const name of ["upstream", "bff"]) {
  const d = yaml.load(fs.readFileSync(`docs/api/dist/${name}.yaml`, "utf8"));
  const comps = d.components?.responses ?? {};
  const missing = [];
  let ops = 0;
  for (const [kind, items] of [
    ["path", d.paths ?? {}],
    ["webhook", d.webhooks ?? {}],
  ]) {
    for (const [p, item] of Object.entries(items))
      for (const [m, op] of Object.entries(item)) {
        if (!["get", "post", "put", "patch", "delete"].includes(m)) continue;
        ops++;
        for (const [ct, mt] of Object.entries(op.requestBody?.content ?? {}))
          if (ct !== "multipart/form-data" && !("example" in mt) && !("examples" in mt))
            missing.push(`${kind} ${m} ${p} request`);
        for (const [code, r0] of Object.entries(op.responses)) {
          const r = r0.$ref ? comps[r0.$ref.split("/").pop()] : r0;
          for (const [ct, mt] of Object.entries(r.content ?? {}))
            if (!mt.schema?.contentMediaType && !("example" in mt) && !("examples" in mt))
              missing.push(`${kind} ${m} ${p} ${code} ${ct}`);
        }
      }
  }
  console.log(name, "operations:", ops, "missing examples:", missing.length);
  missing.forEach((x) => console.log("  ", x));
}
```

ผลที่ควรได้ตอนนี้:

```
upstream operations: 85 missing examples: 0
bff operations: 70 missing examples: 0
```

upstream นับ 90 เพราะรวม webhook 6 ตัวแล้ว
