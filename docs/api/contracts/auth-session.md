# API Contract — Auth / Session

## ข้อมูลเอกสาร

| หัวข้อ             | ค่า                                                                                                       |
| ---------------- | -------------------------------------------------------------------------------------------------------- |
| Domain           | Auth / Session                                                                                           |
| Status           | Draft                                                                                                    |
| Upstream version | 0.1.0                                                                                                    |
| BFF version      | 0.1.0                                                                                                    |
| Requirement      | [requirements/auth-session.md](../requirements/auth-session.md)                                          |
| Swagger UI       | `/api-docs` → "Upstream API" tag **Auth**, **Me** · "BFF API" tag **Session**                            |
| OpenAPI (ไฟล์)    | `docs/api/openapi/upstream/paths/auth.yaml` · `upstream/components/auth.yaml` · `bff/paths/session.yaml` |
| Base URL         | Dev: _รอ BE_ · UAT: _รอ BE_ · Prod: _รอ BE_                                                              |

## Upstream endpoints (Backend implement)

| Method | Path                               | Summary                     | Auth   | Tier         | Requirement | Status |
| ------ | ---------------------------------- | --------------------------- | ------ | ------------ | ----------- | ------ |
| POST   | `/v1/auth/token`                   | Login ด้วยรหัสพนักงาน + รหัสผ่าน | –      | On save      | O-AU-01     | Draft  |
| POST   | `/v1/auth/token/refresh`           | ต่ออายุ token (rotate)        | –      | —            | O-AU-02     | Draft  |
| POST   | `/v1/auth/logout`                  | เพิกถอน refresh token        | Bearer | On save      | O-AU-03     | Draft  |
| GET    | `/v1/me`                           | ข้อมูล IC ของ token           | Bearer | On page open | O-AU-04     | Draft  |
| POST   | `/v1/auth/password-reset-requests` | ส่งลิงก์รีเซ็ต (ตอบ 202 เสมอ)    | –      | On save      | O-AU-05     | Draft  |
| POST   | `/v1/auth/password-resets`         | ตั้งรหัสใหม่ด้วย token           | –      | On save      | O-AU-06     | Draft  |

## BFF endpoints (FE implement)

| Method | Path                              | ใช้ที่หน้าจอ            | Upstream ที่เรียก                          | แทนที่ mock                                      |
| ------ | --------------------------------- | ------------------- | --------------------------------------- | ---------------------------------------------- |
| POST   | `/api/v1/session`                 | Login               | `POST /v1/auth/token` → `GET /v1/me`    | `signIn` (`src/features/auth/api/auth.api.ts`) |
| DELETE | `/api/v1/session`                 | Logout              | `POST /v1/auth/logout`                  | `signOut` (`auth.api.ts`)                      |
| GET    | `/api/v1/session/me`              | เมนูบัญชี, ผู้สร้างรายการ | `GET /v1/me` (cache ใน session)         | `currentIcEndpoint` (`session.api.ts`)         |
| POST   | `/api/v1/password-reset-requests` | ลืมรหัสผ่าน            | `POST /v1/auth/password-reset-requests` | `requestPasswordReset`                         |
| POST   | `/api/v1/password-resets`         | ตั้งรหัสใหม่            | `POST /v1/auth/password-resets`         | `resetPassword`                                |

## Error codes เฉพาะ domain

| code                         | status | เมื่อไร              | หน้าจอทำอะไร                                           |
| ---------------------------- | ------ | ------------------ | ----------------------------------------------------- |
| `AUTH_INVALID_CREDENTIALS`   | 401    | รหัสพนักงาน/รหัสผ่านผิด | `SignInError("credentials")` แล้วแสดงข้อความใต้ฟอร์ม      |
| `AUTH_ACCOUNT_LOCKED`        | 423    | ล็อก                | `SignInError("locked")` แล้วแนะนำให้ติดต่อ IT             |
| `AUTH_ACCOUNT_DISABLED`      | 403    | ไม่ใช่ IC / ถูกปิด     | แสดงเป็นรหัสผิด (ไม่เปิดเผยสถานะบัญชี)                       |
| `AUTH_TOKEN_EXPIRED`         | 401    | access token หมด   | BFF refresh เองแล้ว retry 1 ครั้ง หน้าจอไม่เห็น             |
| `AUTH_REFRESH_TOKEN_INVALID` | 401    | session หมด        | BFF ล้าง cookie แล้วตอบ 401 หน้าจอพาไป `/login`          |
| `RESET_TOKEN_INVALID`        | 400    | ลิงก์หมดอายุหรือใช้แล้ว  | `ResetLinkError` แล้วแสดงปุ่มขอลิงก์ใหม่                    |
| `PASSWORD_POLICY_VIOLATION`  | 422    | รหัสใหม่ไม่ผ่านนโยบาย  | แสดง `errors[]` ใต้ช่องรหัส                              |
| `SESSION_REQUIRED`           | 401    | (BFF) ไม่มี session  | ล้าง cache แล้วพาไป `/login` (จุดเดียวใน `QueryProvider`) |
| `ORIGIN_NOT_ALLOWED`         | 403    | (BFF) ข้าม origin   | — (ไม่เกิดจากหน้าจอของ Portal เอง)                       |

## Flow สำคัญ

### Login

```mermaid
sequenceDiagram
  participant FE as Portal (browser)
  participant BFF
  participant BE as Backend
  FE->>BFF: POST /api/v1/session {employeeId, password}
  BFF->>BE: POST /v1/auth/token (X-Request-Id)
  BE-->>BFF: 200 {accessToken, refreshToken, expiresIn}
  BFF->>BE: GET /v1/me (Bearer)
  BE-->>BFF: 200 Ic
  BFF->>BFF: เก็บ token ใน session store (server-side)
  BFF-->>FE: 200 Session + Set-Cookie: ic_session (HttpOnly)
```

### Request ปกติ + refresh อัตโนมัติ

```mermaid
sequenceDiagram
  participant FE as Portal (browser)
  participant BFF
  participant BE as Backend
  FE->>BFF: GET /api/v1/clients (cookie)
  BFF->>BE: GET /v1/clients (Bearer access)
  BE-->>BFF: 401 AUTH_TOKEN_EXPIRED
  BFF->>BE: POST /v1/auth/token/refresh
  BE-->>BFF: 200 token ใหม่ (refresh rotate)
  BFF->>BE: GET /v1/clients (Bearer ใหม่)
  BE-->>BFF: 200
  BFF-->>FE: 200
```

## Decision log

| วันที่        | การตัดสินใจ                                                                                       | เหตุผล                                                              | ผู้ตัดสินใจ         |
| ---------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | --------------- |
| 2026-12-14 | Token ไม่ไปถึง browser ให้ BFF ถือแทน                                                               | กัน XSS ขโมย token ([architecture.md §7](../../architecture.md))    | FE              |
| 2026-12-14 | Login error แยกได้แค่ "ผิด" กับ "ล็อก"                                                               | ไม่เปิดเผยว่ารหัสพนักงานมีอยู่จริง                                          | FE (รอ BE ยืนยัน) |
| 2026-12-15 | Session store ของ BFF เป็น in-memory หลัง interface `SessionStore` (`src/server/bff/session.ts`)  | ยังรัน instance เดียว เปลี่ยนเป็น Redis ได้โดยไม่แก้ route (เกี่ยวกับ Q-OR-16) | FE              |
| 2026-12-15 | BFF ตอบ `401 SESSION_REQUIRED` (ไม่ส่ง `AUTH_*` ของ Upstream ต่อ) เมื่อไม่มี session หรือ refresh ไม่ผ่าน | หน้าจอมีเงื่อนไขเดียวที่พาไป login                                        | FE              |
| 2026-12-15 | ตรวจ `Origin` ทุก request ที่เปลี่ยน state (`PORTAL_ORIGIN`) → `403 ORIGIN_NOT_ALLOWED`              | กัน CSRF เพิ่มจาก `SameSite=Lax`                                      | FE              |

## Changelog

| Version | วันที่        | เปลี่ยนอะไร                                                                                                                                           | Breaking? |
| ------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| 0.1.0   | 2026-12-14 | Draft แรก                                                                                                                                           | –         |
| 0.1.1   | 2026-12-15 | `Unauthorized` มีตัวอย่าง `SESSION_REQUIRED` (BFF) คู่กับ `AUTH_TOKEN_EXPIRED` (Upstream) · ลง `SESSION_REQUIRED` / `ORIGIN_NOT_ALLOWED` ใน error catalog | ไม่        |
| 0.1.2   | 2026-12-17 | ทุก field, parameter และ response header มี `description` ภาษาอังกฤษ + ภาษาไทย (conventions §2) เปลี่ยนเฉพาะคำอธิบาย                                      | ไม่        |

## Sign-off (Upstream contract)

| บทบาท   | ชื่อ  | วันที่ | Version ที่ตกลง |
| ------- | --- | --- | ------------- |
| FE Lead |     |     |               |
| BE Lead |     |     |               |
