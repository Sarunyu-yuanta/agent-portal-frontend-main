# API Contract — Auth / Session

## ข้อมูลเอกสาร

| หัวข้อ             | ค่า                                                                              |
| ---------------- | ------------------------------------------------------------------------------- |
| Domain           | Auth / Session — **การเข้าสู่ระบบใช้ระบบกลางของ Dev** contract นี้เหลือแค่ `GET /v1/me` |
| Status           | Draft                                                                           |
| Upstream version | 0.2.0                                                                           |
| BFF version      | 0.2.0                                                                           |
| Requirement      | [requirements/auth-session.md](../requirements/auth-session.md)                 |
| Swagger UI       | `/api-docs` → "Upstream API" tag **Me** (BFF API ไม่มี tag ของ Auth แล้ว)          |
| OpenAPI (ไฟล์)    | `docs/api/openapi/upstream/paths/auth.yaml` · `upstream/components/auth.yaml`   |
| Base URL         | Dev: _รอ BE_ · UAT: _รอ BE_ · Prod: _รอ BE_                                     |

## ระบบกลางของ Dev

Dev แจ้งว่าระบบ Authen ใช้ระบบกลางของ Dev อยู่แล้ว จึง**ไม่เขียน login, ต่ออายุ token, logout, ลืมรหัสผ่าน และตั้งรหัสใหม่เป็น spec**
(เอาออกจาก Swagger ทั้ง Upstream และ BFF เมื่อ 2026-12-23)

Portal ต้องการจากระบบกลาง (รอ Dev แจ้ง ดู requirement §9):

- วิธีเชื่อม Portal กับระบบกลาง และวิธี logout (Q-AU-08)
- รูปแบบและอายุของ access token และวิธีต่ออายุ (Q-AU-04)
- Backend รับ token นี้เป็น `Authorization: Bearer` แล้วตอบ `401 AUTH_TOKEN_EXPIRED` เมื่อหมดอายุ (Q-AU-01)
- จำนวน session พร้อมกัน (Q-AU-07)

**โค้ดตอนนี้:** หน้า `/login`, `/forgot-password`, `/reset-password` และ BFF route `/api/v1/session`, `/api/v1/session/me`,
`/api/v1/password-reset-requests`, `/api/v1/password-resets` ยังทำงานเหมือนเดิม (โหมด mock และโหมด http ที่ชี้ไป mock upstream)
แต่ไม่มีใน Swagger แล้ว type ของ route เหล่านี้อยู่ใน `src/server/bff/sign-in-types.ts` แทน type ที่ generate จาก spec
จะเปลี่ยนให้ตรงกับระบบกลางเมื่อได้คำตอบ Q-AU-08

## Upstream endpoints (Backend implement)

| Method | Path     | Summary           | Auth   | Tier         | Requirement | Status |
| ------ | -------- | ----------------- | ------ | ------------ | ----------- | ------ |
| GET    | `/v1/me` | ข้อมูล IC ของ token | Bearer | On page open | O-AU-04     | Draft  |

## BFF endpoints (FE implement)

ไม่มีใน Swagger ข้อมูล IC ที่ login ยังได้จาก `GET /api/v1/session/me` (เรียก `GET /v1/me` แล้ว cache ใน session)
ซึ่งจะออกแบบใหม่ตามวิธีของระบบกลาง

## Error codes เฉพาะ domain

| code                 | status | เมื่อไร                                     | หน้าจอทำอะไร                                           |
| -------------------- | ------ | ----------------------------------------- | ----------------------------------------------------- |
| `AUTH_TOKEN_EXPIRED` | 401    | (Upstream) access token ของระบบกลางหมดอายุ | BFF ต่ออายุแล้ว retry 1 ครั้ง หน้าจอไม่เห็น                   |
| `SESSION_REQUIRED`   | 401    | (BFF) ไม่มี session                         | ล้าง cache แล้วพาไป `/login` (จุดเดียวใน `QueryProvider`) |
| `ORIGIN_NOT_ALLOWED` | 403    | (BFF) ข้าม origin                          | — (ไม่เกิดจากหน้าจอของ Portal เอง)                       |

`AUTH_INVALID_CREDENTIALS`, `AUTH_ACCOUNT_LOCKED`, `AUTH_ACCOUNT_DISABLED`, `AUTH_REFRESH_TOKEN_INVALID`, `RESET_TOKEN_INVALID` และ `PASSWORD_POLICY_VIOLATION`
เอาออกจาก catalog แล้ว (เป็นของระบบกลาง) mock ยังใช้อยู่จนกว่าจะเปลี่ยนตามระบบกลาง

## Decision log

| วันที่        | การตัดสินใจ                                                                                                                                 | เหตุผล                                                              | ผู้ตัดสินใจ         |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | --------------- |
| 2026-12-14 | Token ไม่ไปถึง browser ให้ BFF ถือแทน                                                                                                         | กัน XSS ขโมย token ([architecture.md §7](../../architecture.md))    | FE              |
| 2026-12-14 | Login error แยกได้แค่ "ผิด" กับ "ล็อก"                                                                                                         | ไม่เปิดเผยว่ารหัสพนักงานมีอยู่จริง                                          | FE (รอ BE ยืนยัน) |
| 2026-12-15 | Session store ของ BFF เป็น in-memory หลัง interface `SessionStore` (`src/server/bff/session.ts`)                                            | ยังรัน instance เดียว เปลี่ยนเป็น Redis ได้โดยไม่แก้ route (เกี่ยวกับ Q-OR-16) | FE              |
| 2026-12-15 | BFF ตอบ `401 SESSION_REQUIRED` (ไม่ส่ง `AUTH_*` ของ Upstream ต่อ) เมื่อไม่มี session หรือ refresh ไม่ผ่าน                                           | หน้าจอมีเงื่อนไขเดียวที่พาไป login                                        | FE              |
| 2026-12-15 | ตรวจ `Origin` ทุก request ที่เปลี่ยน state (`PORTAL_ORIGIN`) → `403 ORIGIN_NOT_ALLOWED`                                                        | กัน CSRF เพิ่มจาก `SameSite=Lax`                                      | FE              |
| 2026-12-23 | การเข้าสู่ระบบใช้ระบบกลางของ Dev เอา `/v1/auth/*` (Upstream) และ `/session`, `/session/me`, password reset (BFF) ออกจาก spec เก็บ `GET /v1/me` | Dev แจ้งว่ามีระบบ Authen กลางอยู่แล้ว ไม่ต้องเขียนเป็น spec                  | ผู้ใช้             |
| 2026-12-23 | โค้ด login ของ Portal ทำงานต่อบน mock (type ย้ายไป `src/server/bff/sign-in-types.ts`) จนกว่าจะรู้วิธีของระบบกลาง (Q-AU-08)                        | ไม่ทำให้หน้าจอพัง และไม่เดา flow ของระบบกลาง                            | ผู้ใช้             |

## Changelog

| Version | วันที่        | เปลี่ยนอะไร                                                                                                                                                                                                                                                                                                                                                   | Breaking?              |
| ------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| 0.1.0   | 2026-12-14 | Draft แรก                                                                                                                                                                                                                                                                                                                                                   | –                      |
| 0.1.1   | 2026-12-15 | `Unauthorized` มีตัวอย่าง `SESSION_REQUIRED` (BFF) คู่กับ `AUTH_TOKEN_EXPIRED` (Upstream) · ลง `SESSION_REQUIRED` / `ORIGIN_NOT_ALLOWED` ใน error catalog                                                                                                                                                                                                         | ไม่                     |
| 0.1.2   | 2026-12-17 | ทุก field, parameter และ response header มี `description` ภาษาอังกฤษ + ภาษาไทย (conventions §2) เปลี่ยนเฉพาะคำอธิบาย                                                                                                                                                                                                                                              | ไม่                     |
| 0.2.0   | 2026-12-23 | เอา tag `Auth` (5 path `/v1/auth/*`) และ schema token/reset ออกจาก Upstream, เอา tag `Session` (`/session`, `/session/me`, `/password-reset-requests`, `/password-resets`) และ schema `SignInRequest`, `CurrentIc`, `Session`, `PasswordResetRequest`, `PasswordReset` ออกจาก BFF เหลือ `GET /v1/me` + `Ic` · ตัวอย่าง `Problem` เปลี่ยนเป็น `CLIENT_NOT_IN_BOOK` | ใช่ (endpoint ถูกเอาออก) |

## Sign-off (Upstream contract)

| บทบาท   | ชื่อ  | วันที่ | Version ที่ตกลง |
| ------- | --- | --- | ------------- |
| FE Lead |     |     |               |
| BE Lead |     |     |               |
