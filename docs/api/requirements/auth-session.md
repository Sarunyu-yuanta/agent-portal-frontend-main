# API Requirement — Auth / Session

## 1. ข้อมูลเอกสาร

| หัวข้อ       | ค่า                                                                                              |
| ---------- | ----------------------------------------------------------------------------------------------- |
| Domain     | Auth / Session (เข้าสู่ระบบ, ข้อมูล IC ที่ login, ลืมรหัสผ่าน)                                            |
| Status     | Draft                                                                                           |
| Version    | 0.1                                                                                             |
| Owner (FE) | _ชื่อ_                                                                                            |
| Owner (BE) | _ชื่อ_                                                                                            |
| BA / PO    | _ชื่อ_                                                                                            |
| Jira Epic  | _KEY_                                                                                           |
| Contract   | [contracts/auth-session.md](../contracts/auth-session.md) · Swagger tag `Auth`, `Me`, `Session` |
| อัปเดตล่าสุด  | 2026-12-14                                                                                      |

## 2. Business context

IC/RM เข้า Portal ด้วย **รหัสพนักงาน + รหัสผ่าน** โดยระบบ identity อยู่ที่ฝั่ง Backend
หลัง login ทุกหน้าต้องรู้ว่า IC คือใคร (ชื่อ ตำแหน่ง ทีม/สาขา) เพราะต้องใช้แสดงในเมนู ระบุผู้สร้าง Note/การจอง/การแชร์ และกรองข้อมูล "ของฉัน"
IC ต้องรีเซ็ตรหัสผ่านเองได้ผ่านอีเมล

## 3. หน้าจอที่ใช้ข้อมูลนี้

| หน้าจอ / ส่วน                     | Route                                                  | อ้างอิง                                                          |
| ------------------------------- | ------------------------------------------------------ | -------------------------------------------------------------- |
| Login, ลืมรหัสผ่าน, ตั้งรหัสใหม่       | `/login`, `/forgot-password`, `/reset-password?token=` | [api-by-page.md → เข้าสู่ระบบ](../api-by-page.md#เข้าสู่ระบบ)        |
| เมนูบัญชี (ชื่อ ตำแหน่ง ตัวย่อ), Logout | ทุกหน้า                                                  | [api-by-page.md → โครงหน้าหลัก](../api-by-page.md#โครงหน้าหลัก)    |
| ผู้สร้าง Note / การจอง / การแชร์    | Notes, Orders, Promotions                              | `useCurrentIc()` (`src/features/auth/hooks/use-current-ic.ts`) |

## 4. Data requirements

| #       | ข้อมูล              | ความหมาย / กฎ                      | ตัวอย่าง                    | ชนิด / หน่วย        | บังคับ? | ระบบต้นทาง (เสนอ) | PII?       |
| ------- | ----------------- | ---------------------------------- | ------------------------- | ----------------- | ----- | ---------------- | ---------- |
| D-AU-01 | รหัสพนักงาน         | ใช้ login                           | `100234`                  | string            | ✓     | SSO / IdP        | ✓          |
| D-AU-02 | รหัสผ่าน            | ขั้นต่ำ 8 ตัวอักษร (นโยบายเต็มให้ BE ระบุ) | —                         | string, writeOnly | ✓     | SSO / IdP        | ✓          |
| D-AU-03 | IC id             | รหัสภายในของ IC                     | `IC-000231`               | string            | ✓     | HR / IdP         | –          |
| D-AU-04 | ชื่อที่แสดง (EN)      | ชื่อที่ใช้ระบุผู้สร้างรายการ                | Thanakorn Wattana         | string            | ✓     | HR               | ✓          |
| D-AU-05 | ชื่อที่แสดง (TH)      |                                    | ธนากร วัฒนา                | string            | –     | HR               | ✓          |
| D-AU-06 | ตำแหน่ง            | code + ชื่อ                          | `SENIOR_RM` · Senior RM   | object            | ✓     | HR               | –          |
| D-AU-07 | สาขา / desk       | code + ชื่อ ใช้ตอนจอง                 | `BGN1A01` · Bangna Branch | object            | ✓     | HR               | –          |
| D-AU-08 | อีเมล IC           | ใช้รีเซ็ตรหัส                          | ic.user@example.com       | email             | ✓     | HR / IdP         | ✓          |
| D-AU-09 | สิทธิ์ (permissions) | ใช้ซ่อน/แสดง feature (เช่น Team Head) | `CLIENT_READ`             | string[]          | –     | IdP              | –          |
| D-AU-10 | Token + อายุ       | access/refresh token และอายุเป็นวินาที | 900 / 28800               | string, integer   | ✓     | IdP              | ✓ (secret) |

ตัวย่อชื่อ (initials) BFF คำนวณเอง ไม่ต้องส่ง

## 5. Operations ที่ต้องการ

| #       | ต้องสามารถ…                                | อ่าน/เขียน | Tier         | หมายเหตุ                               |
| ------- | ----------------------------------------- | -------- | ------------ | ------------------------------------- |
| O-AU-01 | ยืนยันตัวตนด้วยรหัสพนักงาน + รหัสผ่าน แล้วได้ token | เขียน     | On save      | error ต้องแยก "รหัสผิด" กับ "บัญชีถูกล็อก" ได้ |
| O-AU-02 | ต่ออายุ session ด้วย refresh token           | เขียน     | —            | rotate refresh token                  |
| O-AU-03 | Logout (เพิกถอน token)                     | เขียน     | On save      | ตอนนี้ปุ่ม Logout แค่เปลี่ยนหน้า              |
| O-AU-04 | ดึงข้อมูล IC ของ token                       | อ่าน      | On page open |                                       |
| O-AU-05 | ขอลิงก์รีเซ็ตรหัสทางอีเมล                       | เขียน     | On save      | ตอบเหมือนกันเสมอ ไม่ว่าอีเมลมีจริงหรือไม่      |
| O-AU-06 | ตั้งรหัสใหม่ด้วย token จากลิงก์                  | เขียน     | On save      | token ใช้ได้ครั้งเดียว                     |

## 6. Non-functional requirements

| เรื่อง        | ค่า                                                                    |
| ----------- | --------------------------------------------------------------------- |
| ปริมาณ       | IC ทั้งหมด ~N คน (BE ระบุ), login พร้อมกันช่วง 08:30–09:30                  |
| Latency     | token p95 ≤ 1 s · `/me` p95 ≤ 300 ms                                  |
| อายุ session | เสนอ access 15 นาที, refresh 8 ชั่วโมง (1 วันทำงาน) ตามนโยบาย IT Security |
| Rate limit  | login: จำกัดต่อ employeeId และต่อ IP · reset: จำกัดต่ออีเมล                 |

## 7. Security และสิทธิ์การเข้าถึง

- Token อยู่ที่ BFF เท่านั้น ส่วน browser ถือ cookie `HttpOnly; Secure; SameSite=Lax`
- ห้ามบอกว่า "ไม่มีรหัสพนักงานนี้" ให้ตอบ `AUTH_INVALID_CREDENTIALS` เหมือนกรณีรหัสผิด
- ล็อกบัญชีหลังใส่ผิดเกิน N ครั้ง (BE ระบุ N และวิธีปลดล็อก)
- Audit log: login สำเร็จ/ไม่สำเร็จ, logout, reset password (BE)
- เปลี่ยนรหัสสำเร็จแล้วให้เพิกถอน session เดิมทั้งหมด

## 8. Business rules และ validation

| #       | กฎ                                                | ใครบังคับ |
| ------- | ------------------------------------------------- | ------- |
| R-AU-01 | รหัสผ่านขั้นต่ำ 8 ตัวอักษร (หน้าจอตรวจแล้ว) ส่วนกฎเต็มอยู่ที่ BE | FE + BE |
| R-AU-02 | ลิงก์รีเซ็ตใช้ได้ครั้งเดียว และมีอายุ (เสนอ 30 นาที)          | BE      |
| R-AU-03 | ต้องเป็นพนักงานที่มีบทบาท IC/RM จึงเข้า Portal ได้         | BE      |

## 9. Open questions for Backend

| #       | คำถาม                                                                   | ทำไมสำคัญ                                      | สมมติฐานใน draft                   | ผู้ตอบ (บทบาท)     | ชื่อ / Jira | กำหนดตอบ | คำตอบ | สถานะ |
| ------- | ----------------------------------------------------------------------- | --------------------------------------------- | --------------------------------- | ---------------- | --------- | -------- | ----- | ----- |
| Q-AU-01 | BFF ต้องยืนยันตัวเองกับ Backend อย่างไร (client credentials / mTLS / API key) | security ของ server-to-server                 | client credentials                | BE + IT Security |           |          |       | Open  |
| Q-AU-02 | ใช้ SSO องค์กร (OIDC/SAML ผ่าน AD) แทน username/password ได้ไหม             | ถ้าได้ flow จะเป็น redirect แทนฟอร์ม              | ใช้ฟอร์ม + `POST /v1/auth/token`    | IT Security      |           |          |       | Open  |
| Q-AU-03 | อีเมลรีเซ็ตส่งจากระบบไหน และตั้ง base URL ของลิงก์ต่อ environment อย่างไร         | ลิงก์ต้องเปิด `/reset-password?token=` ของ Portal | BE ส่ง และตั้ง base URL ใน config    | BE               |           |          |       | Open  |
| Q-AU-04 | token เป็น JWT หรือ opaque, อายุเท่าไร, refresh แบบ rotate ไหม              | BFF ต้องรู้ว่าจะ refresh เมื่อไร                    | JWT 15 นาที / refresh 8 ชม. rotate | BE               |           |          |       | Open  |
| Q-AU-05 | นโยบายรหัสผ่านและการล็อกบัญชี (กี่ครั้ง, ปลดเองหรือติดต่อ IT)                       | ข้อความบนหน้าจอ                                 | ล็อกหลัง 5 ครั้ง                      | IT Security      |           |          |       | Open  |
| Q-AU-06 | มี permission/role list ที่ใช้ซ่อน feature (Team Head, Promotion) ไหม        | feature flag ตอนนี้ hard-code                   | ส่ง `permissions[]`                | BA/PO            |           |          |       | Open  |
| Q-AU-07 | login จาก IC ได้กี่ session พร้อมกัน                                         |                                               | ไม่จำกัด                            | IT Security      |           |          |       | Open  |

## 10. Out of scope

- MFA / OTP (รอคำตอบ Q-AU-02)
- เปลี่ยนรหัสผ่านขณะ login อยู่ (หน้าจอยังไม่มี)
- การจัดการผู้ใช้ (สร้าง/ปิดบัญชี IC)

## 11. Sign-off

| บทบาท   | ชื่อ  | วันที่ | ผล  |
| ------- | --- | --- | --- |
| FE Lead |     |     |     |
| BE Lead |     |     |     |
| BA / PO |     |     |     |
