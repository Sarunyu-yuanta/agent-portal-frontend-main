# API Contract — Command Center

## ข้อมูลเอกสาร

| หัวข้อ             | ค่า                                                                                                                                                                                                                                       |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Domain           | Command Center: Risk alerts (อ่าน + Acknowledge), Call log ของทั้ง book                                                                                                                                                                     |
| Status           | Draft                                                                                                                                                                                                                                    |
| Upstream version | 0.1.0                                                                                                                                                                                                                                    |
| BFF version      | 0.1.0                                                                                                                                                                                                                                    |
| Requirement      | [requirements/command-center.md](../requirements/command-center.md)                                                                                                                                                                      |
| Swagger UI       | `/api-docs` → tag **Command Center**, **Call logs** (ทั้ง Upstream และ BFF)                                                                                                                                                                |
| OpenAPI (ไฟล์)    | `upstream/paths/command-center.yaml` · `upstream/components/command-center.yaml` · `upstream/examples/command-center.yaml` · `bff/paths/command-center.yaml` · `bff/components/command-center.yaml` · `bff/examples/command-center.yaml` |
| Base URL         | Dev: _รอ BE_ · UAT: _รอ BE_ · Prod: _รอ BE_                                                                                                                                                                                              |

## Upstream endpoints (Backend implement)

| Method | Path                                         | Summary                                                          | Tier         | Requirement |
| ------ | -------------------------------------------- | ---------------------------------------------------------------- | ------------ | ----------- |
| GET    | `/v1/risk-alerts?category=&severity=`        | alert ที่ยังเปิดของ book รวมที่ Acknowledge แล้ว                        | Poll 1 นาที   | O-CC-01     |
| POST   | `/v1/risk-alerts/{alertId}/acknowledgements` | บันทึก Acknowledge (ความรุนแรง + ช่วงกำหนดเวลาที่เห็น)                  | ทันที          | O-CC-02     |
| GET    | `/v1/call-logs?clientId=&limit=&offset=`     | call log ของทั้ง book (มีเลขหน้า) ใช้ schema `CallLog` เดียวกับ Clients | Poll 1–5 นาที | O-CC-03     |

## BFF endpoints (FE implement)

| Method | BFF path                                         | Upstream ที่เรียก                                       | แทนที่ใน FE                                 |
| ------ | ------------------------------------------------ | ---------------------------------------------------- | ----------------------------------------- |
| GET    | `/api/v1/risk-alerts` (**aggregate**)            | `/v1/risk-alerts` + `/v1/clients` (เติม `clientName`) | `useRiskAlertsResource`, `mockRiskAlerts` |
| POST   | `/api/v1/risk-alerts/{alertId}/acknowledgements` | ส่งต่อ                                                 | localStorage `risk-alerts:acknowledged`   |
| GET    | `/api/v1/call-logs` (**aggregate**)              | `/v1/call-logs` + `/v1/clients` (เติม `clientName`)   | `buildCallLog`, `CALL_LOG_DATA`           |

ไทล์ลูกค้า/AUM ใช้ `/api/v1/clients` (Clients) ไทล์ KYC ใช้ KYC ของ Clients การ์ด Reminders และ Mini calendar ใช้ `/api/v1/notes` + `/api/v1/calendar/feed` ไม่มี endpoint ใหม่

## Error codes เฉพาะ domain

| code                    | status | เมื่อไร                        | หน้าจอทำอะไร                     |
| ----------------------- | ------ | ---------------------------- | ------------------------------- |
| `ALERT_NOT_FOUND`       | 404    | alert ปิดไปแล้ว หรือไม่อยู่ใน book | ปิดแผงรายละเอียด แล้วโหลดรายการใหม่ |
| `ALERT_NOT_DISMISSIBLE` | 422    | alert นี้ Acknowledge ไม่ได้     | ไม่ควรเกิด (ปุ่มไม่แสดง) แสดง error  |

## Flow สำคัญ

### Acknowledge แล้ว alert กลับมาเมื่อใกล้กำหนด

```mermaid
sequenceDiagram
  participant FE as Portal (browser)
  participant BFF
  participant BE as Backend
  FE->>BFF: GET /api/v1/risk-alerts
  BFF-->>FE: ra-05 { severity: WATCH, dueDate: 2026-12-20, acknowledgement: null }
  Note over FE: ช่วงกำหนดเวลา = THIS_WEEK
  FE->>BFF: POST /api/v1/risk-alerts/ra-05/acknowledgements { severity: WATCH, dueZone: THIS_WEEK }
  BFF->>BE: POST /v1/risk-alerts/ra-05/acknowledgements
  BE-->>FE: 201 { acknowledgedAt, severity: WATCH, dueZone: THIS_WEEK }
  Note over FE: ซ่อน ra-05
  Note over FE,BE: 2026-12-19 — เหลือ 1 วัน
  FE->>BFF: GET /api/v1/risk-alerts (poll)
  BFF-->>FE: ra-05 { acknowledgement: { dueZone: THIS_WEEK } }
  Note over FE: ช่วงตอนนี้ = TOMORROW ≠ THIS_WEEK → แสดงอีกครั้ง
```

## Decision log

| วันที่        | การตัดสินใจ                                                                                                                                                           | เหตุผล                                                                                                    | ผู้ตัดสินใจ            |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------ |
| 2026-12-14 | BE ส่ง alert ที่ Acknowledge แล้วพร้อม `acknowledgement` แล้ว FE ตัดสินใจเองว่าจะซ่อนไหม                                                                                      | กฎ "กลับมาเมื่อความรุนแรงหรือช่วงกำหนดเวลาเปลี่ยน" อยู่ใน FE อยู่แล้ว และช่วงขึ้นกับ "วันนี้" ส่วน BE เก็บบันทึก audit           | FE (รอ Compliance) |
| 2026-12-14 | ตัวเลขประกอบที่เป็นเงินส่งเป็น `Money` ส่วนตัวเลขอื่นส่งเป็นข้อความ                                                                                                               | หน่วยไม่เหมือนกัน หน้าจอไม่ได้คำนวณ                                                                             | FE                 |
| 2026-12-14 | call log ของทั้ง book เป็น endpoint ใหม่ ใช้ schema `CallLog` เดิม และใช้ `offset`                                                                                         | หน้าจอมีเลขหน้าและเลือกขนาดหน้า                                                                               | FE                 |
| 2026-12-14 | BFF เติม `clientName` ให้ alert และ call log                                                                                                                          | หน้าจอแสดงชื่อในทุกแถว ไม่ต้องให้ browser เรียกเพิ่ม                                                               | FE                 |
| 2026-12-14 | ไม่ใส่ Next Best Actions, `ruleCode`, `recommendedAction`                                                                                                             | UI ไม่ได้ใช้จริง (Coming soon / Lorem ipsum / ตั้งใจไม่แสดง)                                                    | FE                 |
| 2026-12-14 | alert ใช้ poll 1 นาทีไปก่อน                                                                                                                                            | ยังไม่รู้ว่า BE ส่ง webhook ได้ไหม (Q-CC-05) ถ้าได้ ใช้ SSE เดิมของ Orders                                          | FE                 |
| 2026-12-21 | FE แปลง `RiskAlert` กลับเป็นรูปเดิมของหน้าจอ: enum เป็นตัวเล็ก/kebab-case, `Money` → `amountThb` + ข้อความ `฿ 2,140,000`, `daysLeft`/ช่วงคำนวณจาก `dueDate` เทียบวันนี้           | หน้าจอไม่ต้องแก้ ใช้สูตรเดียวกับ fixture                                                                         | FE                 |
| 2026-12-21 | `ruleCode` และ `recommendedAction` เป็นค่าว่างในโหมด http                                                                                                              | contract ไม่มี (2026-12-14); ที่เดียวที่แสดง `ruleCode` คือ toast Lorem ipsum ของปุ่ม CTA ที่ยังไม่มีการทำงานจริง        | FE                 |
| 2026-12-21 | Acknowledge โหมด http: ซ่อนทันที → `POST` → โหลดรายการใหม่; `acknowledgement` ของ Backend แปลงเป็น `riskAckId` (`risk:<id>:<severity>:<band>`) แล้วซ่อนเมื่อยังตรงกับตอนนี้      | ใช้กฎ "กลับมาเมื่อความรุนแรง/ช่วงเปลี่ยน" เดิม; `LATER` = `far`, `NONE` = `nodate`; ไม่ใช้ localStorage ในโหมด http | FE                 |
| 2026-12-21 | Acknowledge ไม่สำเร็จ: แสดง alert กลับ + `reportError` (ยังไม่มี UI แจ้ง — Q-CC-08); ยกเลิก Acknowledge ไม่มีใน contract (ไม่มีหน้าจอไหนใช้)                                      | ไม่ให้จอซ่อนสิ่งที่ Backend ไม่ได้บันทึก                                                                            | FE (รอ UX)         |
| 2026-12-21 | Call log ทั้ง book: FE อ่านทุกหน้าด้วย `limit=100` แล้วกรองลูกค้า นับ และแบ่งหน้าในเบราว์เซอร์เหมือนเดิม                                                                            | ตัวกรองลูกค้าแสดงจำนวนสายทั้ง book และการ์ด Dashboard ใช้ข้อมูลชุดเดียวกัน; ข้อมูลไม่กี่ร้อยแถวต่อ IC                       | FE                 |
| 2026-12-21 | ชื่อลูกค้าบนแถว call log มาจากรายชื่อลูกค้า (`/clients`) ก่อน ใช้ `clientName` ของ BFF เมื่อรายชื่อไม่มี; ชื่อ join ไม่ได้ → `clientName` = `clientId` + `unavailable: ["clientNames"]` | ชื่อตรงกับหน้าจออื่น; `CallLogView.clientName` บังคับเป็น string                                                  | FE                 |
| 2026-12-21 | Mock upstream: alert จาก `risk-alerts.json` ประทับเวลาใหม่ทุกคำขอ, Acknowledge เก็บในหน่วยความจำต่อ IC, call log จาก `CALL_LOG_DATA` ตรง (ไม่ใช่ `getCallLogs`)             | หน้าจอโหมด http เหมือนโหมด mock; ไม่นับสายตัวอย่างของลูกค้าที่ไม่มีสายซ้ำ                                             | FE (mock เท่านั้น)    |

## Changelog

| Version | วันที่        | เปลี่ยนอะไร                                                                                                      | Breaking? |
| ------- | ---------- | -------------------------------------------------------------------------------------------------------------- | --------- |
| 0.1.0   | 2026-12-14 | Draft แรก                                                                                                      | –         |
| 0.1.1   | 2026-12-17 | ทุก field, parameter และ response header มี `description` ภาษาอังกฤษ + ภาษาไทย (conventions §2) เปลี่ยนเฉพาะคำอธิบาย | ไม่        |

## Sign-off (Upstream contract)

| บทบาท   | ชื่อ  | วันที่ | Version ที่ตกลง |
| ------- | --- | --- | ------------- |
| FE Lead |     |     |               |
| BE Lead |     |     |               |
