# API Contract — <Domain>

<!--
  วิธีใช้: copy ไฟล์นี้ไปเป็น docs/api/contracts/<domain>.md
  หน้านี้เป็น "หน้าปก" ของ contract: สรุป ลิงก์ การตัดสินใจ และ sign-off
  schema / request / response ฉบับเต็มอยู่ใน OpenAPI (single source of truth) ห้าม copy มาเป็นตาราง
-->

## ข้อมูลเอกสาร

| หัวข้อ             | ค่า                                                                           |
| ---------------- | ---------------------------------------------------------------------------- |
| Domain           | <ชื่อ domain>                                                                  |
| Status           | Draft / In Review / Agreed / Implemented / Deprecated                        |
| Upstream version | `info.version` ใน `docs/api/openapi/upstream/openapi.yaml`                   |
| BFF version      | `info.version` ใน `docs/api/openapi/bff/openapi.yaml`                        |
| Requirement      | [requirements/<domain>.md](../requirements/<domain>.md)                      |
| Swagger UI       | `<dev/UAT URL>/api-docs` → เลือก spec แล้วดู tag `<Tag>`                        |
| OpenAPI (ไฟล์)    | `docs/api/openapi/upstream/paths/<domain>.yaml` · `components/<domain>.yaml` |
| Bundle สำหรับแนบ  | `npm run api:bundle` → `docs/api/dist/upstream.yaml`                         |
| Base URL         | Dev: `<…>` · UAT: `<…>` · Prod: `<…>`                                        |

## Upstream endpoints (Backend implement)

| Method | Path      | Summary | Auth   | Tier  | Requirement | Status |
| ------ | --------- | ------- | ------ | ----- | ----------- | ------ |
| GET    | `/v1/...` |         | Bearer | Daily | O-<XX>-01   | Draft  |

## BFF endpoints (FE implement)

| Method | Path          | ใช้ที่หน้าจอ | Upstream ที่เรียก | แทนที่ endpoint mock             |
| ------ | ------------- | -------- | -------------- | ------------------------------ |
| GET    | `/api/v1/...` |          |                | `xxxEndpoint` (src/features/…) |

## Error codes เฉพาะ domain

นอกเหนือจาก catalog กลางใน [conventions.md §5](../conventions.md#5-error--rfc-9457-problem-details)

| code | status | เมื่อไร | หน้าจอทำอะไร |
| ---- | ------ | ----- | ----------- |

## Flow สำคัญ

```mermaid
sequenceDiagram
  participant FE as Portal (browser)
  participant BFF
  participant BE as Backend
  FE->>BFF: ...
  BFF->>BE: ...
  BE-->>BFF: ...
  BFF-->>FE: ...
```

## Decision log

| วันที่ | การตัดสินใจ | เหตุผล | ผู้ตัดสินใจ |
| --- | --------- | ----- | ------- |

## Changelog

| Version | วันที่ | เปลี่ยนอะไร | Breaking? |
| ------- | --- | --------- | --------- |
| 0.1.0   |     | Draft แรก | –         |

## Sign-off (Upstream contract)

| บทบาท   | ชื่อ  | วันที่ | Version ที่ตกลง |
| ------- | --- | --- | ------------- |
| FE Lead |     |     |               |
| BE Lead |     |     |               |
