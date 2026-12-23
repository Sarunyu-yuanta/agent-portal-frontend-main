# API Requirement — Auth / Session

## 1. ข้อมูลเอกสาร

| หัวข้อ       | ค่า                                                                                      |
| ---------- | --------------------------------------------------------------------------------------- |
| Domain     | Auth / Session (ข้อมูล IC ที่ login · การเข้าสู่ระบบใช้ระบบกลางของ Dev)                         |
| Status     | Draft                                                                                   |
| Version    | 0.2                                                                                     |
| Owner (FE) | _ชื่อ_                                                                                    |
| Owner (BE) | _ชื่อ_                                                                                    |
| BA / PO    | _ชื่อ_                                                                                    |
| Contract   | [contracts/auth-session.md](../contracts/auth-session.md) · Swagger tag `Me` (Upstream) |
| อัปเดตล่าสุด  | 2026-12-23                                                                              |

## 2. Business context

**การเข้าสู่ระบบใช้ระบบกลางของ Dev** (ตัดสินใจ 2026-12-23) ไม่ได้เขียนเป็น spec ใน contract นี้ ได้แก่ login, ต่ออายุ token, logout,
ลืมรหัสผ่าน/ตั้งรหัสใหม่ วิธีเชื่อมต่อ (redirect, รูปแบบ token, อายุ session) รอ Dev แจ้ง ดู §9

หลัง login ทุกหน้าต้องรู้ว่า IC คือใคร (ชื่อ ตำแหน่ง ทีม/สาขา) เพราะต้องใช้แสดงในเมนู ระบุผู้สร้าง Note/การจอง/การแชร์ และกรองข้อมูล "ของฉัน"
ส่วนนี้ยังอยู่ใน contract คือ `GET /v1/me`

หน้า `/login`, `/forgot-password`, `/reset-password` ของ Portal ยังทำงานบน mock ไปก่อน จนกว่าจะรู้วิธีของระบบกลาง

## 3. หน้าจอที่ใช้ข้อมูลนี้

| หน้าจอ / ส่วน                                 | Route                                                  | อ้างอิง                                                          |
| ------------------------------------------- | ------------------------------------------------------ | -------------------------------------------------------------- |
| Login, ลืมรหัสผ่าน, ตั้งรหัสใหม่ (ระบบกลางของ Dev) | `/login`, `/forgot-password`, `/reset-password?token=` | [api-by-page.md → เข้าสู่ระบบ](../api-by-page.md#เข้าสู่ระบบ)        |
| เมนูบัญชี (ชื่อ ตำแหน่ง ตัวย่อ), Logout             | ทุกหน้า                                                  | [api-by-page.md → โครงหน้าหลัก](../api-by-page.md#โครงหน้าหลัก)    |
| ผู้สร้าง Note / การจอง / การแชร์                | Notes, Orders, Promotions                              | `useCurrentIc()` (`src/features/auth/hooks/use-current-ic.ts`) |

## 4. Data requirements

| #       | ข้อมูล              | ความหมาย / กฎ                       | ตัวอย่าง                    | ชนิด / หน่วย        | บังคับ? | ระบบต้นทาง (เสนอ) | PII?       |
| ------- | ----------------- | ----------------------------------- | ------------------------- | ----------------- | ----- | ---------------- | ---------- |
| D-AU-01 | รหัสพนักงาน         | ใช้ login (ระบบกลางของ Dev)          | `100234`                  | string            | ✓     | SSO / IdP        | ✓          |
| D-AU-02 | รหัสผ่าน            | อยู่ที่ระบบกลางของ Dev ไม่ผ่าน contract นี้ | —                         | string, writeOnly | ✓     | SSO / IdP        | ✓          |
| D-AU-03 | IC id             | รหัสภายในของ IC                      | `IC-000231`               | string            | ✓     | HR / IdP         | –          |
| D-AU-04 | ชื่อที่แสดง (EN)      | ชื่อที่ใช้ระบุผู้สร้างรายการ                 | Thanakorn Wattana         | string            | ✓     | HR               | ✓          |
| D-AU-05 | ชื่อที่แสดง (TH)      |                                     | ธนากร วัฒนา                | string            | –     | HR               | ✓          |
| D-AU-06 | ตำแหน่ง            | code + ชื่อ                           | `SENIOR_RM` · Senior RM   | object            | ✓     | HR               | –          |
| D-AU-07 | สาขา / desk       | code + ชื่อ ใช้ตอนจอง                  | `BGN1A01` · Bangna Branch | object            | ✓     | HR               | –          |
| D-AU-08 | อีเมล IC           | อีเมลที่ทำงาน                          | ic.user@example.com       | email             | ✓     | HR / IdP         | ✓          |
| D-AU-09 | สิทธิ์ (permissions) | ใช้ซ่อน/แสดง feature (เช่น Team Head)  | `CLIENT_READ`             | string[]          | –     | IdP              | –          |
| D-AU-10 | Token + อายุ       | ออกโดยระบบกลางของ Dev (Q-AU-04)     | 900 / 28800               | string, integer   | ✓     | IdP              | ✓ (secret) |

ตัวย่อชื่อ (initials) BFF คำนวณเอง ไม่ต้องส่ง

## 5. Operations ที่ต้องการ

| #       | ต้องสามารถ…                                    | อ่าน/เขียน | Tier         | หมายเหตุ                           |
| ------- | --------------------------------------------- | -------- | ------------ | --------------------------------- |
| O-AU-01 | ~~ยืนยันตัวตนด้วยรหัสพนักงาน + รหัสผ่าน แล้วได้ token~~ | เขียน     | —            | ระบบกลางของ Dev (ไม่อยู่ใน contract) |
| O-AU-02 | ~~ต่ออายุ session ด้วย refresh token~~           | เขียน     | —            | ระบบกลางของ Dev (ไม่อยู่ใน contract) |
| O-AU-03 | ~~Logout (เพิกถอน token)~~                     | เขียน     | —            | ระบบกลางของ Dev (ไม่อยู่ใน contract) |
| O-AU-04 | ดึงข้อมูล IC ของ token                           | อ่าน      | On page open | `GET /v1/me`                      |
| O-AU-05 | ~~ขอลิงก์รีเซ็ตรหัสทางอีเมล~~                       | เขียน     | —            | ระบบกลางของ Dev (ไม่อยู่ใน contract) |
| O-AU-06 | ~~ตั้งรหัสใหม่ด้วย token จากลิงก์~~                  | เขียน     | —            | ระบบกลางของ Dev (ไม่อยู่ใน contract) |

## 6. Non-functional requirements

| เรื่อง        | ค่า                                                   |
| ----------- | ---------------------------------------------------- |
| ปริมาณ       | IC ทั้งหมด ~N คน (BE ระบุ), login พร้อมกันช่วง 08:30–09:30 |
| Latency     | `/me` p95 ≤ 300 ms                                   |
| อายุ session | ตามระบบกลางของ Dev (Q-AU-04)                         |
| Rate limit  | login/reset อยู่ที่ระบบกลางของ Dev                       |

## 7. Security และสิทธิ์การเข้าถึง

- Token อยู่ที่ BFF เท่านั้น ส่วน browser ถือ cookie `HttpOnly; Secure; SameSite=Lax`
- รหัสผ่าน การล็อกบัญชี audit log ของ login/logout และ reset password เป็นหน้าที่ของระบบกลางของ Dev
- Backend ตรวจ access token ที่ระบบกลางออก แล้วกรองข้อมูลตาม IC ใน token (ห้ามรับ `icId` จาก client)

## 8. Business rules และ validation

| #       | กฎ                                                     | ใครบังคับ |
| ------- | ------------------------------------------------------ | ------- |
| R-AU-01 | ~~รหัสผ่านขั้นต่ำ 8 ตัวอักษร~~ นโยบายรหัสผ่านอยู่ที่ระบบกลางของ Dev | Dev     |
| R-AU-02 | ~~ลิงก์รีเซ็ตใช้ได้ครั้งเดียว~~ อยู่ที่ระบบกลางของ Dev              | Dev     |
| R-AU-03 | ต้องเป็นพนักงานที่มีบทบาท IC/RM จึงเข้า Portal ได้              | BE      |

## 9. Open questions for Backend

| #       | คำถาม                                                                                                                        | ทำไมสำคัญ                                                                    | สมมติฐานใน draft                         | ผู้ตอบ (บทบาท)      | ชื่อ  | กำหนดตอบ   | คำตอบ                                                                                         | สถานะ  |
| ------- | ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | --------------------------------------- | ----------------- | --- | ---------- | --------------------------------------------------------------------------------------------- | ------ |
| Q-AU-01 | BFF ยืนยันตัวเองกับ Backend อย่างไร (client credentials / mTLS / API key) และใช้ token จากระบบกลางของ Dev เรียก Backend ได้ตรง ๆ ไหม | security ของ server-to-server                                               | client credentials + Bearer จากระบบกลาง | Dev + IT Security |     |            |                                                                                               | Open   |
| Q-AU-02 | ใช้ SSO องค์กร (OIDC/SAML ผ่าน AD) แทน username/password ได้ไหม                                                                  | ถ้าได้ flow จะเป็น redirect แทนฟอร์ม                                            | ใช้ฟอร์ม + `POST /v1/auth/token`          | IT Security       | ผู้ใช้ | 2026-12-23 | ใช้ระบบ Authen กลางของ Dev ไม่เขียนเป็น spec ใน contract นี้ วิธีเชื่อม (redirect/ฟอร์ม) ถามต่อใน Q-AU-08 | Closed |
| Q-AU-03 | อีเมลรีเซ็ตส่งจากระบบไหน และตั้ง base URL ของลิงก์ต่อ environment อย่างไร                                                              | ลิงก์ต้องเปิด `/reset-password?token=` ของ Portal                               | BE ส่ง และตั้ง base URL ใน config          | BE                | ผู้ใช้ | 2026-12-23 | ไม่เกี่ยวกับ contract นี้แล้ว ระบบกลางของ Dev ดูแลการรีเซ็ตรหัส                                          | Closed |
| Q-AU-04 | token จากระบบกลางเป็น JWT หรือ opaque, อายุเท่าไร, ต่ออายุอย่างไร                                                                   | BFF ต้องรู้ว่าจะต่ออายุเมื่อไร                                                      | JWT 15 นาที / refresh 8 ชม. rotate       | Dev               |     |            |                                                                                               | Open   |
| Q-AU-05 | นโยบายรหัสผ่านและการล็อกบัญชี (กี่ครั้ง, ปลดเองหรือติดต่อ IT)                                                                            | ข้อความบนหน้าจอ                                                               | ล็อกหลัง 5 ครั้ง                            | IT Security       | ผู้ใช้ | 2026-12-23 | ไม่เกี่ยวกับ contract นี้แล้ว ระบบกลางของ Dev ดูแล                                                    | Closed |
| Q-AU-06 | มี permission/role list ที่ใช้ซ่อน feature (Team Head, Promotion) ไหม และมาจาก `/v1/me` หรือจาก token ของระบบกลาง                  | feature flag ตอนนี้ hard-code                                                 | ส่ง `permissions[]` ใน `/v1/me`          | BA/PO + Dev       |     |            |                                                                                               | Open   |
| Q-AU-07 | IC login ได้กี่ session พร้อมกัน (กำหนดที่ระบบกลาง)                                                                                 |                                                                             | ไม่จำกัด                                  | Dev               |     |            |                                                                                               | Open   |
| Q-AU-08 | Portal เชื่อมกับระบบกลางของ Dev อย่างไร (redirect OIDC / ฝังฟอร์ม / ใช้ cookie ร่วม domain) และ logout ทำอย่างไร                      | หน้า `/login`, `/forgot-password`, `/reset-password` ของ Portal ต้องเปลี่ยนตามนี้ | ยังไม่มี                                   | Dev               |     |            |                                                                                               | Open   |

## 10. Out of scope

- Login, ต่ออายุ token, logout, ลืมรหัสผ่าน, MFA / OTP (ระบบกลางของ Dev)
- เปลี่ยนรหัสผ่านขณะ login อยู่ (หน้าจอยังไม่มี)
- การจัดการผู้ใช้ (สร้าง/ปิดบัญชี IC)

## 11. Sign-off

| บทบาท   | ชื่อ  | วันที่ | ผล  |
| ------- | --- | --- | --- |
| FE Lead |     |     |     |
| BE Lead |     |     |     |
| BA / PO |     |     |     |
