# API Hub — Requirement + Contract ของ IC Portal

เอกสารชุดนี้เป็นจุดตั้งต้นในการตกลง API ระหว่าง **ทีม Frontend** (เจ้าของ Portal + BFF) กับ **ทีม Backend** (เจ้าของ Database + Auth)
เอกสารทั้งหมดอยู่ใน git (repo นี้) เป็นตัวจริงที่เดียว ไม่ยกขึ้น Confluence ให้แชร์ลิงก์ไฟล์ใน repo และ Swagger UI แทน

## บทบาทของแต่ละฝั่ง

```
Browser (IC Portal)  ──►  BFF (Next.js Route Handlers, repo นี้)  ──►  Backend API  ──►  Database / ระบบหลังบ้าน
      ▲                          ▲                                        ▲
      │  BFF contract            │  Upstream contract                     │
      │  (ทีม FE เป็นเจ้าของ)       │  (ตกลงร่วมกัน · Backend implement)         │  (Backend เป็นเจ้าของ)
```

| ฝั่ง       | ทำอะไร                                                                                                | เป็นเจ้าของเอกสาร                         |
| -------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Frontend | หน้าจอ, เขียน **API Requirement**, ร่าง **Upstream contract**, ทำ BFF และ **BFF contract**               | Requirement, BFF contract, ร่าง Upstream |
| BFF      | รวมหลาย upstream call ต่อหน้า, map shape, เก็บ token ไว้ฝั่ง server (HttpOnly cookie), ซ่อน credential ภายใน | BFF contract                            |
| Backend  | ทบทวนร่าง, ตอบ Open questions, ปรับ contract ให้ตรงกับข้อมูลจริงใน DB, implement Upstream API และ Auth       | Upstream contract (หลัง Agreed)          |

> ฝั่ง FE ไม่เห็น Database จึงเขียน requirement จาก **สิ่งที่หน้าจอต้องการ** ไม่ได้เขียนจากตาราง
> ทุกจุดที่ไม่แน่ใจให้เขียนลง **Open questions** ใน requirement ห้ามเดาเงียบ ๆ

## หลักการ (Best practice ที่ใช้)

1. **Design-first / Consumer-driven**: ตกลง contract ก่อนเขียนโค้ด ทั้งสองฝั่งทำงานขนานกันได้ เพราะ FE/BFF ใช้ mock ตาม contract ได้ทันที
2. **Requirement ≠ Contract**
   - Requirement (ภาษาคน, Markdown ใน git) บอกว่า _ต้องการอะไร ทำไม สดแค่ไหน ปริมาณเท่าไร ใครเห็นได้_
   - Contract (OpenAPI 3.1, YAML ใน git) บอกว่า _request/response หน้าตาอย่างไร_
3. **OpenAPI ใน git คือ single source of truth**: ที่อื่นให้ลิงก์ไปที่ Swagger UI หรือแนบไฟล์ bundle ห้าม copy schema ไปเป็นตาราง เพราะจะไม่ตรงกันในไม่ช้า
4. **สอง contract แยกกัน**: Upstream เป็นภาษาของ domain ส่วน BFF เป็นภาษาของหน้าจอ ถ้า Backend เปลี่ยน upstream แก้แค่ BFF หน้าจอไม่ต้องแก้
5. **Conventions กลางตกลงครั้งเดียว** ([conventions.md](conventions.md)) ทุก endpoint ต้องทำตาม และ lint บังคับใน CI
6. **ทุกการเปลี่ยนแปลงมี version + changelog** และ breaking change ต้องผ่านกระบวนการ deprecate

## Lifecycle ของ contract

```
Draft ──► In Review ──► Agreed (v1.0) ──► Implemented ──► Deprecated
  FE ร่าง     BE ทบทวน/ตอบ    sign-off ทั้งสองฝั่ง   BE deploy UAT        มี Sunset date
              Open questions   (ล็อก version)      FE ต่อ BFF จริง
```

| สถานะ       | เงื่อนไขเข้า                                                                              | ใครทำ   |
| ----------- | -------------------------------------------------------------------------------------- | ------- |
| Draft       | FE เขียน requirement + ร่าง OpenAPI ผ่าน `npm run api:lint`                               | FE      |
| In Review   | ส่งลิงก์ไฟล์ใน repo (requirement + contract) + Swagger ให้ BE, นัด review (30–60 นาที/domain) | FE → BE |
| Agreed      | Open questions ปิดครบ (หรือย้ายไป version ถัดไป), sign-off ในหน้า Contract                  | FE + BE |
| Implemented | BE deploy บน UAT แล้ว, BFF ต่อจริงผ่าน, ทดสอบตาม example ใน spec                           | BE + FE |
| Deprecated  | มี version ใหม่มาแทน, ประกาศ `Sunset` date (อย่างน้อย 1 sprint)                            | BE      |

**Version**: ใช้ `info.version` ใน OpenAPI แบบ SemVer

- `0.x`: ช่วง Draft/In Review เปลี่ยนได้อิสระ
- `1.0.0`: Agreed
- minor: เพิ่ม field หรือ endpoint (non-breaking)
- patch: แก้เฉพาะคำอธิบาย/ตัวอย่าง ไม่เปลี่ยนรูปร่าง
- major: breaking ต้องมี path ใหม่ `/v2/...` หรือมีช่วงที่ให้ทั้งสองแบบอยู่ร่วมกัน

**เพิ่ม field:** ทุก field, parameter และ response header ต้องมี `description` ภาษาอังกฤษ + ภาษาไทย ตาม [conventions §2](conventions.md#2-json)
`npm run api:lint` จะ fail ถ้าไม่มี (`scripts/check-api-descriptions.mjs` บอก `ไฟล์:บรรทัด` ที่ยังขาด)

## RACI

| งาน                         | FE  | BE  | BA/PO |
| --------------------------- | --- | --- | ----- |
| เขียน API Requirement        | R/A | C   | C     |
| ร่าง Upstream contract       | R   | C   | I     |
| ตอบ Open questions / map DB | C   | R/A | C     |
| Sign-off Upstream contract  | A   | A   | I     |
| Implement Upstream API      | I   | R/A | I     |
| BFF contract + BFF          | R/A | I   | I     |

## โครงไฟล์

```
docs/api/
  README.md                  ← หน้านี้ (API Hub)
  conventions.md             ← API Guidelines กลาง
  templates/
    requirement-template.md  ← copy ไปเริ่ม domain ใหม่
    contract-template.md
  requirements/<domain>.md   ← API Requirement ต่อ domain
  contracts/<domain>.md      ← หน้า Contract ต่อ domain (สรุป + ลิงก์ Swagger + changelog + sign-off)
  openapi/
    common/                  ← schema/parameter/response ที่ใช้ร่วม (Problem, Money, PageInfo …)
    upstream/                ← Backend → BFF   (openapi.yaml + paths/ + components/ + webhooks/)
    bff/                     ← BFF → Frontend
  dist/                      ← ผลจาก npm run api:bundle (gitignore)
redocly.yaml                 ← กฎ lint (camelCase, kebab-case path, ต้องมี operationId/summary/4xx)
```

Domain ที่ทำแล้ว:

| Domain                                                  | Requirement                                                        | Contract                                                     | สถานะ |
| ------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------ | ----- |
| Auth/Session (`/v1/me` เท่านั้น · login ใช้ระบบกลางของ Dev) | [requirements/auth-session.md](requirements/auth-session.md)       | [contracts/auth-session.md](contracts/auth-session.md)       | Draft |
| Clients                                                 | [requirements/clients.md](requirements/clients.md)                 | [contracts/clients.md](contracts/clients.md)                 | Draft |
| Orders                                                  | [requirements/orders.md](requirements/orders.md)                   | [contracts/orders.md](contracts/orders.md)                   | Draft |
| Product Catalog                                         | [requirements/product-catalog.md](requirements/product-catalog.md) | [contracts/product-catalog.md](contracts/product-catalog.md) | Draft |
| Insights                                                | [requirements/insights.md](requirements/insights.md)               | [contracts/insights.md](contracts/insights.md)               | Draft |
| Notes, Reminders, Calendar                              | [requirements/notes-calendar.md](requirements/notes-calendar.md)   | [contracts/notes-calendar.md](contracts/notes-calendar.md)   | Draft |
| Command Center                                          | [requirements/command-center.md](requirements/command-center.md)   | [contracts/command-center.md](contracts/command-center.md)   | Draft |

ทุก domain ที่อยู่ในเฟสนี้มี draft ครบแล้ว

ยังไม่ทำในเฟสนี้: Compliance, Pipeline, Promotion/Events, Performance / IC Learning / Team Head (หน้า Coming soon), AI Insights และ Next Best Actions (ไม่มีทางเข้าจาก UI)

Orders เป็น domain แรกที่มี **Webhook** (Backend → BFF) และ **SSE** (BFF → browser) ดูกติกาที่ [conventions.md §12–13](conventions.md#12-webhook-backend--bff)
ใน Swagger UI ฝั่ง Upstream จะเห็น webhook อยู่ในส่วน **Webhooks** แยกจาก endpoint ปกติ

## เริ่ม domain ใหม่

1. Copy `templates/requirement-template.md` ไปเป็น `requirements/<domain>.md` แล้วกรอกจาก [api-by-page.md](../api-by-page.md) (ส่วนบนหน้าจอ → Data requirements)
2. เพิ่ม `openapi/upstream/paths/<domain>.yaml` + `components/<domain>.yaml` แล้ว `$ref` จาก `openapi.yaml`
3. ทำแบบเดียวกันใน `openapi/bff/` สำหรับ endpoint ตามหน้าจอ
4. `npm run api:lint` ต้องผ่าน
5. Copy `templates/contract-template.md` ไปเป็น `contracts/<domain>.md`
6. เปิด PR แล้วเปลี่ยนสถานะเป็น In Review
7. แจ้งคนตอบคำถามทุกคน ตาม [แจ้งคนตอบคำถาม](#แจ้งคนตอบคำถาม) แล้วนัดประชุม review

## แจ้งคนตอบคำถาม

ตาราง Open questions ไม่ได้แจ้งใครเอง ถ้าไม่ส่งออกไป คนตอบจะไม่รู้ว่ามีคำถามรออยู่

1. **ใส่ผู้ตอบทุกข้อ** ในคอลัมน์ "ผู้ตอบ (บทบาท)" ได้แก่ BE, BA/PO, Compliance หรือ IT Security
   เพราะไม่ใช่ทุกข้อที่ Backend ตอบได้ (ดูคำอธิบายบทบาทใน [requirement-template.md](templates/requirement-template.md))
2. **ใส่ชื่อคนตอบและกำหนดตอบ** ลงในช่อง "ชื่อ" และ "กำหนดตอบ" ของตารางในไฟล์ requirement (ไม่ใช้ Jira)
3. **ส่งข้อความสั้น ๆ** ในช่องทางของทีม (Slack/Teams/อีเมล) ให้ทุกคนที่เกี่ยวข้อง ตามรูปแบบนี้

   ```
   [API Review] <Domain> — Draft v0.1 พร้อมให้ review
   บริบท: <1–2 บรรทัด ใครใช้ ใช้ทำอะไร>
   Requirement: <ลิงก์ไฟล์ใน repo>   Swagger: <ลิงก์ /api-docs>
   คำถามที่รอคำตอบจากคุณ: Q-CL-03, Q-CL-05 (ดูในข้อ 9 ของไฟล์ requirement)
   ขอคำตอบภายใน <วันที่> / ประชุม review <วัน เวลา>
   ```

4. **ติดตาม** จากคอลัมน์ "สถานะ" ในตารางของทุก requirement (เช่น `grep -n "| Open" docs/api/requirements/*.md`) เปิดดูใน standup
   เมื่อได้คำตอบให้เขียนลงช่อง "คำตอบ" เปลี่ยนสถานะเป็น Closed แล้วแก้ OpenAPI ตามคำตอบ (เปิด PR)

## คำสั่ง

| คำสั่ง                                | ทำอะไร                                                                            |
| ----------------------------------- | --------------------------------------------------------------------------------- |
| `npm run api:lint`                  | ตรวจทั้งสอง spec (อยู่ใน `npm run check` แล้ว)                                         |
| `npm run api:bundle`                | รวมเป็นไฟล์เดียว `docs/api/dist/{upstream,bff}.yaml` ใช้ส่ง BE                         |
| `API_DOCS_ENABLED=true npm run dev` | เปิด Swagger UI ที่ `http://localhost:3000/api-docs` (มี dropdown สลับ Upstream / BFF) |

**Swagger UI** เสิร์ฟจาก route handler `src/app/api-docs/` ซึ่ง bundle YAML ใน `docs/api/openapi` ทุกครั้งที่โหลด (แก้ไฟล์แล้ว refresh ได้เลย)

- `/api-docs/bundle/upstream` และ `/api-docs/bundle/bff` คือ spec ที่ bundle แล้ว (dev: รัน Redocly CLI ทุกครั้งที่โหลด · production: อ่าน `docs/api/dist/*.yaml` ที่ `npm run build` สร้างไว้) Swagger UI โหลดจากตรงนี้ เพราะถ้าให้ Swagger resolve `$ref` ข้ามไฟล์เองจะช้ามาก (~30 วินาที)
- `/api-docs/openapi/<ไฟล์>.yaml` คือไฟล์ต้นฉบับทีละไฟล์

- ปิดไว้ถ้าไม่ได้ตั้ง `API_DOCS_ENABLED=true` (ตอบ 404) contract เปิดเผยโครงระบบภายใน จึงเปิดเฉพาะที่ผู้ดูมีสิทธิ์เห็น
  **production (Vercel) เปิดแล้วตั้งแต่ 2026-12-22** ตามที่เจ้าของงานตัดสินใจ เพื่อส่งลิงก์ `/api-docs` ให้ทีม Backend ถ้าระบบเปิดให้คนนอกเข้าถึงเมื่อไร ให้ปิด (`vercel env rm API_DOCS_ENABLED production`) หรือใส่การป้องกันก่อน
- asset ของ Swagger UI เสิร์ฟจาก origin ตัวเอง จึงผ่าน CSP ใน `next.config.ts` ไม่ต้องใช้ CDN
- `next.config.ts` มี `outputFileTracingIncludes` ของ `/api-docs` (`docs/api/dist`, `docs/api/openapi`, `swagger-ui-dist`) ให้ serverless และ `output: "standalone"` ได้ไฟล์ครบ

## การแชร์เอกสาร

ไม่ยกเอกสารขึ้น Confluence (ตัดสินใจ 2026-12-22) เพื่อไม่ให้มีสองที่ที่ต้องแก้ให้ตรงกัน

- **Requirement / Contract / Conventions**: ส่งลิงก์ไฟล์ใน repo (branch หรือ PR) Markdown, ตาราง และ Mermaid แสดงผลบน Git ได้เลย
- **Swagger**: ลิงก์ไป `/api-docs` ของ dev/UAT หรือรัน `npm run api:bundle` แล้วส่ง `docs/api/dist/{upstream,bff}.yaml`
- คำตอบ Open questions, การตัดสินใจ และ sign-off เขียนลงไฟล์ใน repo (ตารางข้อ 9, Decision log, ตาราง Sign-off) แล้วเปิด PR
