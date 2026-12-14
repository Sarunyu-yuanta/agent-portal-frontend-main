# API Contract — Insights

## ข้อมูลเอกสาร

| หัวข้อ             | ค่า                                                                                                                                                                                                   |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Domain           | Insights (House View, Research, นักวิเคราะห์, Insights กองทุน) — อ่านอย่างเดียว                                                                                                                             |
| Status           | Draft                                                                                                                                                                                                |
| Upstream version | 0.1.0                                                                                                                                                                                                |
| BFF version      | 0.1.0                                                                                                                                                                                                |
| Requirement      | [requirements/insights.md](../requirements/insights.md)                                                                                                                                              |
| Swagger UI       | `/api-docs` → tag **Insights** (ทั้ง Upstream และ BFF)                                                                                                                                                 |
| OpenAPI (ไฟล์)    | `upstream/paths/insights.yaml` · `upstream/components/insights.yaml` · `upstream/examples/insights.yaml` · `bff/paths/insights.yaml` · `bff/components/insights.yaml` · `bff/examples/insights.yaml` |
| Base URL         | Dev: _รอ BE_ · UAT: _รอ BE_ · Prod: _รอ BE_                                                                                                                                                          |

## Upstream endpoints (Backend implement)

ทุก endpoint เป็น `GET` ใช้ Bearer token

| Path                                                | Summary                                                  | Tier       | Requirement |
| --------------------------------------------------- | -------------------------------------------------------- | ---------- | ----------- |
| `/v1/house-view-editions?period=&category=&limit=`  | ฉบับ House View + การ์ด (ล่าสุดก่อน)                          | Daily      | O-IN-01     |
| `/v1/house-view-editions/{editionId}`               | ฉบับเดียว                                                  | Daily      | O-IN-02     |
| `/v1/house-view-strategies/{strategyId}`            | บทความ + `analystIds` + `relatedProducts`                | On open    | O-IN-03     |
| `/v1/research-reports?categoryId=&q=&date=&symbol=` | รายงาน Research (cursor)                                 | Poll 5 นาที | O-IN-04     |
| `/v1/research-categories`                           | หมวด Research                                            | Daily      | O-IN-05     |
| `/v1/analysts`                                      | นักวิเคราะห์                                                | Daily      | O-IN-06     |
| `/v1/fund-insights?limit=8&offset=`                 | Insights กองทุน (มีเลขหน้า)                                 | Daily      | O-IN-07     |
| `/v1/documents/{documentId}/content`                | ไฟล์ PDF ของฉบับ (`pdf`) และรายงาน (`pdf`) — endpoint กลาง | On click   | O-IN-08     |

## BFF endpoints (FE implement)

path ของ BFF คือ `/api/v1/insights/…` ส่งต่อรูปร่างจาก upstream ตรง ๆ ยกเว้นหน้าบทความ

| BFF path                                                   | Upstream ที่เรียก                             | แทนที่ใน FE                                                                                     |
| ---------------------------------------------------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------- |
| `/api/v1/insights/house-view-editions`                     | ส่งต่อ                                       | `useInsightStrategies`                                                                        |
| `/api/v1/insights/strategies/{strategyId}` (**aggregate**) | บทความ + ฉบับ + นักวิเคราะห์ + สินค้าจาก catalog | `useInsightStrategy`, `INSIGHT_DETAIL`, `getRelatedProducts`, `getRecommendedFundsForInsight` |
| `/api/v1/insights/research-reports`                        | ส่งต่อ                                       | `useResearch` (รายงาน), แท็บ Research หน้าหุ้น (`?symbol=`)                                       |
| `/api/v1/insights/research-categories`                     | ส่งต่อ                                       | `RESEARCH_CATS`                                                                               |
| `/api/v1/insights/analysts`                                | ส่งต่อ                                       | `useAnalysts`, `useResearch` (นักวิเคราะห์)                                                      |
| `/api/v1/insights/fund-insights`                           | ส่งต่อ                                       | `useMutualFundInsights(page)`                                                                 |
| `/api/v1/documents/{documentId}?disposition=`              | ส่งต่อ (stream)                              | `RESEARCH_PDF_URL`, ไฟล์ตัวอย่างของ House View                                                   |

## Error codes เฉพาะ domain

เพิ่ม `CONTENT_NOT_FOUND` (404) ใน catalog กลาง: บทความหรือฉบับที่ไม่มีอยู่ หน้าจอแสดง not-found

## Flow สำคัญ

### หน้าบทความ (aggregate)

```mermaid
sequenceDiagram
  participant FE as Portal (browser)
  participant BFF
  participant BE as Backend
  FE->>BFF: GET /api/v1/insights/strategies/s1
  BFF->>BE: GET /v1/house-view-strategies/s1
  BE-->>BFF: { editionId, analystIds, relatedProducts }
  par
    BFF->>BE: GET /v1/house-view-editions/hv-2026-07
    BFF->>BE: GET /v1/analysts
    BFF->>BE: GET /v1/structured-products?ids=ko-wmt
    BFF->>BE: GET /v1/fixed-income-bonds/mqdc482b-0
    BFF->>BE: GET /v1/funds?ids=mf-ugisfx-n
  end
  BFF-->>FE: { strategy, analysts, relatedProducts, samePeriod, unavailable: [] }
```

ถ้าเรียกส่วนเสริมไม่สำเร็จ BFF ใส่ชื่อส่วนนั้นใน `unavailable` และยังตอบ 200 ถ้าดึงตัวบทความไม่ได้จึงตอบ error

## Decision log

| วันที่        | การตัดสินใจ                                                                 | เหตุผล                                                               | ผู้ตัดสินใจ       |
| ---------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------- | ------------- |
| 2026-12-14 | ฉบับ House View ส่ง `periodStart`/`periodEnd` แทนข้อความ "22–26 มิถุนายน 2569" | FE จัดรูปตามภาษาเอง และชื่อไฟล์ PDF ใช้ช่วงวันที่                             | FE            |
| 2026-12-14 | บทความส่ง `relatedProducts` เป็น `ProductRef` (ใช้ร่วมกับ catalog)             | ตอนนี้สินค้าไม่ผูกกับบทความ FE เดาจากประเภทสินทรัพย์                          | FE (รอ BA/PO) |
| 2026-12-14 | กองทุนที่แนะนำส่ง `fundId` + `symbol`                                         | หน้าจอแสดง symbol แต่ลิงก์ด้วย id ตอนนี้ FE แปลง symbol เองและทิ้งตัวที่หาไม่เจอ | FE            |
| 2026-12-14 | Insights กองทุนใช้ `offset` แทน cursor                                      | หน้าจอมีเลขหน้า กระโดดไปหน้าไหนก็ได้                                      | FE            |
| 2026-12-14 | PDF ส่งเป็น `DocumentRef` แล้วดาวน์โหลดผ่าน API (conventions §15) ไม่ใช่ URL     | ต้องตรวจสิทธิ์ทุกครั้ง และเปิดในแท็บใหม่ได้ด้วย cookie ของ Portal               | FE            |
| 2026-12-14 | ไม่ใส่ `/ai-insights` และปุ่ม/การ์ดที่ไม่ทำงาน                                    | ยึดเฉพาะสิ่งที่ UI ใช้จริง                                                 | FE            |

## Changelog

| Version | วันที่        | เปลี่ยนอะไร | Breaking? |
| ------- | ---------- | --------- | --------- |
| 0.1.0   | 2026-12-14 | Draft แรก | –         |

## Sign-off (Upstream contract)

| บทบาท   | ชื่อ  | วันที่ | Version ที่ตกลง |
| ------- | --- | --- | ------------- |
| FE Lead |     |     |               |
| BE Lead |     |     |               |
