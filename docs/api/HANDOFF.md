# Handoff — API Requirement + Contract (สถานะ ณ 2026-12-14)

ไฟล์นี้ใช้ส่งต่องานให้ Claude session ใหม่ (หรือเครื่องอื่น) อ่านไฟล์นี้ก่อน แล้วค่อยเริ่มงาน

## Prompt สำหรับ session ใหม่

```
อ่าน docs/api/HANDOFF.md, docs/api/README.md และ docs/api/conventions.md ก่อน
แล้วทำต่อจากหัวข้อ "งานที่เหลือ" ข้อ <ใส่เลขข้อ> ตอบเป็นภาษาไทย ใช้ศัพท์เทคนิคภาษาอังกฤษ
ทำตาม "กติกาที่ต้องยึด" ในไฟล์นี้ทุกข้อ
```

## 1. ทำอะไรไปแล้ว

**เป้าหมาย:** ทีม FE เขียน API Requirement, API Contract และ BFF ส่วน Backend เป็นเจ้าของ DB และ Auth
เอกสารเขียนให้ยกขึ้น Confluence ได้ทันที และมี Swagger UI ให้ดู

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
Auth/Session, Clients, Orders (รวม webhook + SSE), Product Catalog, Insights, Notes/Reminders/Calendar, Command Center
และ Documents (ดาวน์โหลด PDF ผ่าน `DocumentRef`)

**ขนาดตอนนี้:**

- Upstream มี 90 operations (รวม webhook 6 ตัว)
- BFF มี 75 operations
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

## 2. ⚠️ ยังไม่ได้ commit

งานทั้งหมดอยู่ใน working tree ของ branch `refactor/clean-code` ยังไม่ได้ commit หรือ push
ต้อง commit + push (หรือ copy ไฟล์) ก่อน จึงจะเห็นบนเครื่องอื่น

ไฟล์ที่เกี่ยวข้อง:

```
?? docs/api/            ← ทั้งโฟลเดอร์ (รวมไฟล์นี้)
?? redocly.yaml
?? src/app/api-docs/
?? src/lib/api-docs/
 M .env.example         ← API_DOCS_ENABLED
 M .gitignore
 M package.json / package-lock.json   ← @redocly/cli, script api:lint / api:bundle, swagger-ui
 M docs/api-by-page.md, docs/handover.md, docs/mock-data-inventory.md
```

## 3. งานที่เหลือ

### 3.1 งานเก็บเล็กเก็บน้อย (ทำได้ทันที)

1. **Commit + push** งานข้างบน (ถามผู้ใช้ก่อนทุกครั้ง)
2. **Sync `docs/api-by-page.md`** กับ endpoint ที่เพิ่มในรอบตรวจ ตอนนี้ยังไม่ได้พูดถึง:
   - BFF: `/orders/records`, `GET /proposals`, `/order-activities`, `/catalog/fixed-income-issuers`
   - Upstream: `/v1/order-activities`, `/v1/clients/{id}/activities`, `/v1/fixed-income-issuers`
   - `include=contact` ของ `/v1/clients`
3. เปลี่ยน Status ในตาราง domain ของ `README.md` จาก Draft เป็น In Review เมื่อเริ่ม review

### 3.2 กระบวนการกับ Backend (ยังไม่เริ่ม)

ทำตามหัวข้อ "แจ้งคนตอบคำถาม" ใน `README.md`

4. **เอาขึ้น Confluence:** 1 หน้าต่อ requirement และ 1 หน้าต่อ contract แล้วลิงก์ไป Swagger UI
   ห้าม copy schema ไปเป็นตาราง
5. **เปิด Jira ticket ทีละคำถาม** (label `api-open-question`) แล้วใส่ผู้ตอบและกำหนดตอบ
   คำถามที่ยัง Open แยกตามโดเมน:

   | โดเมน           | จำนวนคำถาม |
   | --------------- | ---------- |
   | Auth            | 7          |
   | Clients         | 14         |
   | Command Center  | 7          |
   | Insights        | 8          |
   | Notes/Calendar  | 9          |
   | Orders          | 21         |
   | Product Catalog | 18         |

6. **แจ้ง Backend เรื่อง breaking change ของรอบ 0.2.0:**
   - Catalog list เปลี่ยนจาก `cursor` เป็น `offset` และ `page.total` บังคับ (`CountedPageInfo`)
   - หุ้นกู้ไทย: `issuerId` เป็น array และ `couponMin`/`couponMax` เปลี่ยนเป็น `couponBand`
   - field บังคับใหม่:
     - `Booking.accountNo`
     - `GlobalBond.updatedAt`
     - `GlobalBondIssuer.fullName`
     - `FundTheme.heroTitle`
     - `CorporateAction.record`
   - BFF `/clients` ส่งทั้ง book (ไม่มี `limit`/`cursor`/`sort`)
   - Call log ฝั่ง BFF เปลี่ยน `id` เป็น `callId`
   - BFF overview ย้าย `contact` ไปอยู่ใน `client`
7. **ประชุม review → sign-off** (ตาราง Sign-off ท้ายทุกไฟล์) เมื่อได้คำตอบให้แก้ OpenAPI ตามคำตอบ แล้วขึ้น changelog

### 3.3 Domain ที่ผู้ใช้สั่งว่า "ยังไม่ต้องทำ"

8. Compliance, Pipeline, Promotion/Events: รอผู้ใช้สั่ง
9. Performance, IC Learning, Team Head: เป็นหน้า Coming soon
10. AI Insights, Next Best Actions: ไม่มีทางเข้าจาก UI

ถ้าจะทำ ให้ใช้ขั้นตอน "เริ่ม domain ใหม่" ใน `README.md`

### 3.4 Implementation (อยู่นอก scope ของ plan เอกสาร ยังไม่ได้เริ่ม)

11. **BFF จริง** เป็น Next.js Route Handlers (Next.js 16.2.6: อ่าน `node_modules/next/dist/docs/` ก่อนเขียน)
    เริ่มจาก `/api/v1/session` และ `/api/v1/clients`
12. **Webhook receiver** `POST /api/v1/webhooks/backend`:
    - ตรวจ HMAC
    - dedupe ด้วย `eventId`
    - เทียบ `resource.version`
13. **SSE** `GET /api/v1/events`:
    - heartbeat
    - replay ด้วย `Last-Event-ID`
    - `resync`
    - Redis pub/sub ถ้ามีหลาย instance (Q-OR-16)
14. **สลับ FE จาก mock ไปเรียก BFF** ทีละโดเมน:
    - `orders-context.tsx` (`placeOrder`, `cancelBooking`, `sendRequirementRequest`, `sendProposal`)
    - `clientsEndpoint`
    - `catalog.api.ts`
    - ฯลฯ

    ดู "แทนที่ใน FE" ในตาราง BFF ของแต่ละ contract

### 3.5 ปัญหาฝั่ง FE ที่เจอตอนตรวจ (ไม่ใช่ช่องโหว่ของ spec แต่ต้องแก้ตอนต่อ API)

15. **Thai structured:**
    - route `/thai-structured/[theme]` หาสินค้าจากธีม และ Orders ใช้ id ปลอม `thai-<theme>` ต้องเปลี่ยนเป็น `productId`
    - ขั้นต่ำและ notional เป็นค่าคงที่ใน `thai-structured-data.ts` ให้ใช้ `minTicket`/`targetAmount` จาก Orders แทน
16. **Global bond:** `GB_MIN_TICKET`/`globalBondQuotaUsd` เป็นค่าที่ FE คิดเอง ให้ใช้ `OrderBookCard` แทน
17. **Top Idea:** route ตรวจกับชุด 5 sector คงที่ และรูปการ์ดผูกกับ sector ถ้า Backend ส่ง `ideaId` ใหม่มาจะขึ้น not found
    และ `TopIdea` ยังไม่มีรูป
18. **ปุ่มหรือตัวกรองที่ยังไม่ทำงาน** (จงใจไม่ใส่ใน contract):
    - ตัวกรอง DR/ETF: ตอนทำจริงต้องให้ issuer/country เลือกได้หลายค่า และต้องมี endpoint ให้ตัวเลือก
    - แท็บช่วงเวลาของกองทุน
    - แถว prospectus
    - ปุ่ม Factsheet/Term Sheet ของ Global bond
    - ปุ่มตัวกรองของ Top Idea / Investment Solution
19. **บั๊ก UI กองทุน:**
    - การ์ดบอกว่าเป็นค่ารายวัน แต่ตัวเลขคือผลตอบแทน 1 ปี (R-PC-05)
    - sublabel ค่าธรรมเนียมเป็น "(Front-end Fee)" ทั้งสามตัว
    - tax planner hard-code 30% และใช้กองทุนชุดเดียวกันทุกประเภท
20. `PackageFilesModal` ยังเป็น `alert()`: ให้ต่อกับ `GET /api/v1/documents/package`
21. `/orders/client/[clientId]` ไม่มีลิงก์ไปถึง จึงไม่ได้ใส่ใน contract (ลบหน้าหรือเพิ่มลิงก์ก็ได้)

## 4. กติกาที่ต้องยึด (ผู้ใช้สั่งไว้)

- **ใส่เฉพาะสิ่งที่ UI แสดงหรือทำจริง** ไม่ใส่:
  - ปุ่มที่ไม่ทำงาน
  - `alert()`
  - ของที่ขึ้นว่า coming soon
  - หน้าที่ไม่มีทางเข้า
  - ตัวอย่างที่เคยถูกสั่งเอาออก: แท็บ 9-box
- เอกสาร (requirement/contract) เป็นภาษาไทย ใช้ศัพท์เทคนิคภาษาอังกฤษ ส่วนข้อความใน OpenAPI เป็นภาษาอังกฤษ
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
- ทุกการตัดสินใจลงใน Decision log ของ contract ทุกการเปลี่ยน spec ลง Changelog ทุก error code ใหม่ลงใน `conventions.md`
- **ห้าม:**
  - commit ถ้าผู้ใช้ไม่ได้สั่ง
  - อัปโหลด spec ขึ้นบริการภายนอก (เช่น editor.swagger.io)
  - เปิด Swagger ใน production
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
upstream operations: 90 missing examples: 0
bff operations: 75 missing examples: 0
```

upstream นับ 90 เพราะรวม webhook 6 ตัวแล้ว
