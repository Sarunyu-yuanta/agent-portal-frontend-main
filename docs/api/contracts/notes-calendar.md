# API Contract — Notes, Reminders และ Calendar

## ข้อมูลเอกสาร

| หัวข้อ             | ค่า                                                                                                                                                                                                                                   |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Domain           | Notes (CRUD) + Calendar feed (อ่านอย่างเดียว)                                                                                                                                                                                           |
| Status           | Draft                                                                                                                                                                                                                                |
| Upstream version | 0.1.0                                                                                                                                                                                                                                |
| BFF version      | 0.1.0                                                                                                                                                                                                                                |
| Requirement      | [requirements/notes-calendar.md](../requirements/notes-calendar.md)                                                                                                                                                                  |
| Swagger UI       | `/api-docs` → tag **Notes**, **Calendar** (ทั้ง Upstream และ BFF)                                                                                                                                                                      |
| OpenAPI (ไฟล์)    | `upstream/paths/{notes,calendar}.yaml` · `upstream/components/{notes,calendar}.yaml` · `upstream/examples/{notes,calendar}.yaml` · `bff/paths/{notes,calendar}.yaml` · `bff/components/calendar.yaml` · `bff/examples/calendar.yaml` |
| Base URL         | Dev: _รอ BE_ · UAT: _รอ BE_ · Prod: _รอ BE_                                                                                                                                                                                          |

## Upstream endpoints (Backend implement)

| Method | Path                                                             | Summary                                            | Tier    | Requirement |
| ------ | ---------------------------------------------------------------- | -------------------------------------------------- | ------- | ----------- |
| GET    | `/v1/notes?clientId=&reminderFrom=&reminderTo=`                  | โน้ตของ IC ที่เรียก (cursor)                           | On open | O-NC-01     |
| POST   | `/v1/notes` (`Idempotency-Key`)                                  | สร้างโน้ต                                            | ทันที     | O-NC-02     |
| PATCH  | `/v1/notes/{noteId}` (`application/merge-patch+json`)            | แก้เฉพาะ field ที่เปลี่ยน                               | ทันที     | O-NC-03     |
| DELETE | `/v1/notes/{noteId}`                                             | ลบ (ลบซ้ำตอบ 204)                                   | ทันที     | O-NC-04     |
| GET    | `/v1/calendar/corporate-actions?from=&to=&assetClass=&clientId=` | Corporate action + เหตุการณ์สินค้า พร้อมลูกค้าใน book ที่ถือ | Daily   | O-NC-05     |
| GET    | `/v1/calendar/market-events?from=&to=&clientId=`                 | งานของโต๊ะ                                          | Daily   | O-NC-06     |
| GET    | `/v1/market-holidays?from=&to=&market=`                          | วันหยุด SET/ธนาคาร รวมวันชดเชย                        | Yearly  | O-NC-07     |

ช่วง `from`–`to` ยาวได้ไม่เกิน 400 วัน (ปฏิทินโหลดวันหยุดปีก่อน ปีนี้ และปีหน้า)

## BFF endpoints (FE implement)

| Method         | BFF path                                                    | Upstream ที่เรียก                 | แทนที่ใน FE                            |
| -------------- | ----------------------------------------------------------- | ------------------------------ | ------------------------------------ |
| GET / POST     | `/api/v1/notes`                                             | ส่งต่อ                           | `seedNotesEndpoint`, `addNote`       |
| PATCH / DELETE | `/api/v1/notes/{noteId}`                                    | ส่งต่อ                           | `editNote`, `removeNote`             |
| GET            | `/api/v1/calendar/feed?from=&to=&clientId=` (**aggregate**) | 3 endpoint ของ Calendar พร้อมกัน | `marketFeed(month)`, `holidaysByDay` |

โน้ตที่มีวันเตือนไม่อยู่ใน `/calendar/feed` เพราะ Portal ถือรายการโน้ตไว้อยู่แล้ว (`useNotes` โหลดครั้งเดียวใน layout) หน้าจอรวมสองแหล่งเองเหมือนตอนนี้

## Error codes เฉพาะ domain

| code                 | status | เมื่อไร                     | หน้าจอทำอะไร                              |
| -------------------- | ------ | ------------------------- | ---------------------------------------- |
| `NOTE_EMPTY`         | 422    | หัวข้อและเนื้อหาว่างทั้งคู่        | ไม่ควรเกิด (FE กันไว้) แสดง error + ปุ่มลองใหม่ |
| `NOTE_NOT_FOUND`     | 404    | ไม่มีโน้ต หรือเป็นโน้ตของ IC อื่น | เอาโน้ตออกจากรายการ                       |
| `CLIENT_NOT_IN_BOOK` | 403    | `clientIds` มีลูกค้านอก book | แสดง error ที่ตัวเลือกลูกค้า                   |

## Flow สำคัญ

### Auto-save บน `/notes`

```mermaid
sequenceDiagram
  participant FE as Portal (browser)
  participant BFF
  participant BE as Backend
  Note over FE: กด New Note → draft ในเครื่อง (ยังไม่เรียก API)
  FE->>BFF: POST /api/v1/notes (พิมพ์ตัวแรก, Idempotency-Key)
  BFF->>BE: POST /v1/notes
  BE-->>BFF: 201 { id: nt-8f21c0 }
  BFF-->>FE: 201
  loop หยุดพิมพ์ 0.8 วินาที
    FE->>BFF: PATCH /api/v1/notes/nt-8f21c0 { title?, body? }
    BFF->>BE: PATCH /v1/notes/nt-8f21c0
    BE-->>FE: 200 (ผ่าน BFF)
  end
  FE->>BFF: PATCH … { reminderDate: "2026-12-16" } (เปลี่ยนวันเตือน: ส่งทันที)
  Note over FE: ลบข้อความจนว่างแล้วออกจากโน้ต
  FE->>BFF: DELETE /api/v1/notes/nt-8f21c0
  BFF->>BE: DELETE /v1/notes/nt-8f21c0
  BE-->>FE: 204
```

### เปิดปฏิทินเดือนธันวาคม

```mermaid
sequenceDiagram
  participant FE as Portal (browser)
  participant BFF
  participant BE as Backend
  FE->>BFF: GET /api/v1/calendar/feed?from=2026-11-30&to=2027-01-10
  par
    BFF->>BE: GET /v1/calendar/corporate-actions?from=…&to=…
    BFF->>BE: GET /v1/calendar/market-events?from=…&to=…
    BFF->>BE: GET /v1/market-holidays?from=…&to=…
  end
  BFF-->>FE: { corporateActions, events, holidays, unavailable: [] }
  Note over FE: รวมกับโน้ตที่มี reminderDate ในช่วงนี้ แล้ววาดตาราง
```

## Decision log

| วันที่        | การตัดสินใจ                                                                                                                                             | เหตุผล                                                                                                                                                                           | ผู้ตัดสินใจ         |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 2026-12-14 | วันเตือนเป็น `reminderDate` (วันที่อย่างเดียว) แทน timestamp 09:00                                                                                            | UI เลือกได้แค่วัน และเทียบเป็นวัน; timestamp จากเวลาเครื่องทำให้วันเลื่อนถ้าเครื่องไม่ได้อยู่เวลาไทย                                                                                                | FE              |
| 2026-12-14 | ไม่ใส่ `reminderDone`, `author`, `createdAt`                                                                                                            | UI ไม่มีปุ่มทำเสร็จ และไม่แสดงผู้เขียน/เวลาสร้าง ผู้เขียนคือ IC ใน token                                                                                                                      | FE              |
| 2026-12-14 | แก้โน้ตด้วย `PATCH` (merge patch) แบบ last-write-wins                                                                                                    | auto-save ส่งเฉพาะ field ที่เปลี่ยน โน้ตมีเจ้าของคนเดียว                                                                                                                                 | FE              |
| 2026-12-14 | BE ส่ง `clientIds` ของ corporate action/งาน กรองตาม book ของ IC                                                                                        | FE ไม่มีข้อมูลการถือครองของทั้ง book และห้ามเห็นลูกค้าของ IC อื่น                                                                                                                            | FE              |
| 2026-12-14 | Corporate action ลิงก์ไปสินค้าด้วย `ProductRef` แทน `href`                                                                                                 | ใช้รูปแบบเดียวกับ Product Catalog และ Insights                                                                                                                                      | FE              |
| 2026-12-14 | ตารางรายละเอียดของ corporate action เป็น label/value ที่จัดรูปแล้ว                                                                                           | label ต่างกันตามประเภท (XD มี 14 ช่อง) หน้าจอแสดงตรง ๆ ไม่ได้คำนวณ                                                                                                                     | FE              |
| 2026-12-14 | BE คำนวณวันชดเชย                                                                                                                                       | เป็นประกาศของทางการ ไม่ควรเดาที่ FE                                                                                                                                                 | FE              |
| 2026-12-14 | BFF `GET /api/v1/notes` (ไม่มี `limit`) ส่งโน้ตทั้งหมดในหน้าเดียว และ `page.total` บังคับ                                                                       | sidebar ค้นหาและแยกแท็บ All / With clients / With reminder ในเบราว์เซอร์ ถ้าได้ไม่ครบผลจะขาดโดยไม่รู้ตัว                                                                                   | FE              |
| 2026-12-21 | FE ถือวันเตือนเป็น `reminderAt` (09:00 น. ของวันนั้น เวลาไทย) และแปลงกับ `reminderDate` (วันตามเวลาไทย) ตอนรับ/ส่ง                                               | หน้าจอทุกจุดอ่าน `reminderAt` อยู่แล้ว; ไม่ต้องแก้หน้าจอ                                                                                                                                   | FE              |
| 2026-12-21 | การเขียนโน้ตแสดงบนจอทันที แล้วส่ง BFF ตามลำดับต่อโน้ต (สร้าง → patch → ลบ); โน้ตที่สร้างในเครื่องใช้ id ในเครื่องต่อ (FE จับคู่กับ id ของ Backend)                            | auto-save พิมพ์ต่อเนื่อง ห้ามให้ editor remount เพราะ id เปลี่ยนกลางการพิมพ์; patch ส่งเฉพาะ field ที่เปลี่ยนจากครั้งล่าสุดที่บันทึกสำเร็จ                                                               | FE              |
| 2026-12-21 | โน้ตที่ไม่มีทั้งหัวข้อและเนื้อหาไม่ส่งบันทึก                                                                                                                         | Backend ตอบ 422 `NOTE_EMPTY`; editor ลบโน้ตว่างเมื่อออกจากโน้ตอยู่แล้ว (`DELETE`)                                                                                                       | FE              |
| 2026-12-21 | บันทึกไม่สำเร็จ: log ผ่าน `reportError` (2026-12-22: ไม่โหลดรายการใหม่แล้ว ข้อความที่พิมพ์ยังอยู่บนจอ + toast พร้อมปุ่มลองใหม่ที่ส่งคำขอเดิมอีกครั้ง — Q-NC-10)                  | ไม่ให้จอแสดงสิ่งที่ Backend ไม่มี                                                                                                                                                       | FE (รอ UX)      |
| 2026-12-21 | Mock upstream เริ่มแต่ละ IC ด้วยโน้ตตัวอย่างเดียวกับโหมด mock (`nt-demo01`) เก็บในหน่วยความจำจน server restart                                                   | หน้าจอโหมด http เหมือนโหมด mock ตอนเปิด                                                                                                                                            | FE (mock เท่านั้น) |
| 2026-12-21 | FE ขอ `/calendar/feed` ทีละเดือน ด้วยช่วง 6 สัปดาห์ของตารางเดือน (`monthGrid`); corporate action และงานของโต๊ะเก็บเฉพาะวันในเดือนนั้น วันหยุดเก็บทั้งตาราง              | หน้าจอทุกจุดวาง action/งานเฉพาะเดือนของมัน (วันที่ล้นมาจากเดือนข้างเคียงมาจากคำขอของเดือนนั้น) แต่วาดวันหยุดทุกช่องที่เห็น; cache ต่อเดือน ทุกหน้าจอใช้ร่วมกัน (`/reminders` ขอ 3 เดือนเป็น 3 คำขอ ไม่ใช่ช่วงเดียว) | FE              |
| 2026-12-21 | FE แปลง `ProductRef` กลับเป็นลิงก์ catalog สำหรับ `FIXED_INCOME_BOND`, `STRUCTURED_PRODUCT`, `FUND`, `GLOBAL_BOND_ISSUER`; ประเภทอื่นแสดงแต่ไม่มีลิงก์            | ตรงกับลิงก์ที่หน้าจอมีอยู่แล้ว หุ้นและหุ้นกู้ต่างประเทศรายตัวยังไม่มีหน้าที่ปฏิทินลิงก์ไป                                                                                                                   | FE              |
| 2026-12-21 | FE สร้าง id ของวันหยุดจากวัน (`hol:<date>:<market>` / `:sub`) และเก็บวันหยุดวันละ 1 รายการ (รายการแรก)                                                        | contract ไม่มี id ของวันหยุด; ตารางเดือนแสดงวันหยุดวันละช่องเดียว (กติกาเดิมของ `holidaysByDay`)                                                                                            | FE              |
| 2026-12-21 | ส่วนที่อยู่ใน `unavailable` หรือ feed โหลดไม่สำเร็จ: ส่วนนั้นว่าง + `reportError` (2026-12-22: + แถบบนปฏิทินและปฏิทินของ Dashboard บอกส่วนที่หาย พร้อมปุ่มลองใหม่ — Q-NC-11) | ยังไม่มีหน้าจอไหนมีที่บอกว่าข้อมูลขาด                                                                                                                                                     | FE (รอ UX)      |
| 2026-12-21 | BFF ตรวจช่วง (`from` ≤ `to` ≤ `from` + 400 วัน) เองก่อนเรียก upstream                                                                                     | ช่วงผิดเป็นความผิดของผู้เรียก (400) ไม่ใช่ 3 ส่วน unavailable                                                                                                                             | FE              |
| 2026-12-21 | แท็บ Reminders ของลูกค้ายังกรองในเบราว์เซอร์จาก feed ของเดือน ไม่ส่ง `clientId`                                                                                | ใช้ cache เดียวกับ Dashboard/กระดิ่ง ไม่ต้องขอซ้ำ; `clientId` ยังอยู่ใน contract สำหรับใช้ภายหลัง                                                                                             | FE              |
| 2026-12-21 | Mock upstream สร้าง 3 รายการจาก seed เดียวกับโหมด mock (`mock-market-feed`) id เดิม                                                                       | หน้าจอโหมด http เหมือนโหมด mock                                                                                                                                                   | FE (mock เท่านั้น) |

## Changelog

| Version | วันที่        | เปลี่ยนอะไร                                                                                                      | Breaking? |
| ------- | ---------- | -------------------------------------------------------------------------------------------------------------- | --------- |
| 0.1.0   | 2026-12-14 | Draft แรก                                                                                                      | –         |
| 0.2.0   | 2026-12-14 | `NotePage.page.total` บังคับ · BFF ส่งโน้ตทั้งหมด                                                                    | ไม่        |
| 0.2.1   | 2026-12-17 | ทุก field, parameter และ response header มี `description` ภาษาอังกฤษ + ภาษาไทย (conventions §2) เปลี่ยนเฉพาะคำอธิบาย | ไม่        |

## Sign-off (Upstream contract)

| บทบาท   | ชื่อ  | วันที่ | Version ที่ตกลง |
| ------- | --- | --- | ------------- |
| FE Lead |     |     |               |
| BE Lead |     |     |               |
