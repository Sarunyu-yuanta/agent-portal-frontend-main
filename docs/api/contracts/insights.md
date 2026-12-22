# API Contract — Insights

## ข้อมูลเอกสาร

| หัวข้อ             | ค่า                                                                                                                                                                                                   |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Domain           | Insights (House View, Research, นักวิเคราะห์, Insights กองทุน) — อ่านอย่างเดียว                                                                                                                             |
| Status           | Draft                                                                                                                                                                                                |
| Upstream version | 0.2.0                                                                                                                                                                                                |
| BFF version      | 0.3.0                                                                                                                                                                                                |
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

| วันที่        | การตัดสินใจ                                                                                                                                                                                                        | เหตุผล                                                                                                 | ผู้ตัดสินใจ         |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | --------------- |
| 2026-12-14 | ฉบับ House View ส่ง `periodStart`/`periodEnd` แทนข้อความ "22–26 มิถุนายน 2569"                                                                                                                                        | FE จัดรูปตามภาษาเอง และชื่อไฟล์ PDF ใช้ช่วงวันที่                                                               | FE              |
| 2026-12-14 | บทความส่ง `relatedProducts` เป็น `ProductRef` (ใช้ร่วมกับ catalog)                                                                                                                                                    | ตอนนี้สินค้าไม่ผูกกับบทความ FE เดาจากประเภทสินทรัพย์                                                            | FE (รอ BA/PO)   |
| 2026-12-14 | กองทุนที่แนะนำส่ง `fundId` + `symbol`                                                                                                                                                                                | หน้าจอแสดง symbol แต่ลิงก์ด้วย id ตอนนี้ FE แปลง symbol เองและทิ้งตัวที่หาไม่เจอ                                   | FE              |
| 2026-12-14 | Insights กองทุนใช้ `offset` แทน cursor                                                                                                                                                                             | หน้าจอมีเลขหน้า กระโดดไปหน้าไหนก็ได้                                                                        | FE              |
| 2026-12-14 | PDF ส่งเป็น `DocumentRef` แล้วดาวน์โหลดผ่าน API (conventions §15) ไม่ใช่ URL                                                                                                                                            | ต้องตรวจสิทธิ์ทุกครั้ง และเปิดในแท็บใหม่ได้ด้วย cookie ของ Portal                                                 | FE              |
| 2026-12-14 | ไม่ใส่ `/ai-insights` และปุ่ม/การ์ดที่ไม่ทำงาน                                                                                                                                                                           | ยึดเฉพาะสิ่งที่ UI ใช้จริง                                                                                   | FE              |
| 2026-12-21 | `StrategySection.imageUrl` และ `Analyst.photoUrl` เป็น `uri-reference` (path ของ portal เช่น `/insights/s1-profitability.svg` หรือ URL เต็มของ CDN)                                                                  | รูปบทความและรูปนักวิเคราะห์ตอนนี้เป็นไฟล์ของ portal; เหมือน `TopIdea.imageUrl` ของ Catalog                      | FE              |
| 2026-12-21 | BFF `StrategyView` เพิ่ม `edition` (id, period, periodStart, periodEnd) เป็น null ถ้าโหลดฉบับไม่ได้                                                                                                                     | หัวข้อ "บทวิเคราะห์อื่นในช่วง …" ต้องใช้ช่วงของฉบับ BFF โหลดฉบับอยู่แล้วสำหรับ `samePeriod` จึงไม่ต้องให้ browser เรียกเพิ่ม | FE              |
| 2026-12-21 | FE แปลงฉบับเป็นการ์ดเดิม: ช่วงเวลาเขียนเป็นภาษาไทย ปี พ.ศ. ทุกภาษา ("กรกฎาคม 2569", "22–26 มิถุนายน 2569"), หมวด `HOT_ISSUE` → "Hot issue", เหตุผลสั้นจาก `rationale`                                                          | หน้าจอจัดกลุ่ม สี และคำแปลจากค่าเดิม; fixture เขียนช่วงเป็นภาษาไทยทุกภาษา                                        | FE              |
| 2026-12-21 | ปุ่ม PDF ของกลุ่มดาวน์โหลด `pdf` ของฉบับผ่าน `/api/v1/documents/{documentId}` ด้วยชื่อ `fileName`                                                                                                                          | โหมด mock ยังเป็นไฟล์ตัวอย่างชื่อเดียวกัน                                                                      | FE              |
| 2026-12-21 | บรรทัดวันที่ของบทความเป็น `publishedDate` ("01 กรกฎาคม 2026") — บทความรายสัปดาห์จึงแสดงวันเผยแพร่แทนช่วงสัปดาห์แบบโหมด mock (Q-IN-09)                                                                                         | contract มีวันเผยแพร่วันเดียว                                                                              | FE (รอ BA/PO)   |
| 2026-12-21 | สินค้าที่เกี่ยวข้องแปลงด้วยตัวแปลงเดียวกับ Catalog (`toStructuredProduct`, `toFixedIncomeBond`, `toGlobalBondIssuer`, `toMutualFund`) จึงมีข้อยกเว้นเดียวกับ Catalog                                                              | การ์ดสินค้าเหมือนหน้า Catalog โหมด http                                                                    | FE              |
| 2026-12-21 | "บทวิเคราะห์อื่น" ของบทความที่อยู่ใน Insights กองทุน ยังกรองด้วย fixture (`findMutualFundInsightByDetailId`) จนกว่า Insights รอบ 2 จะต่อ fund insights                                                                        | กฎเดิม: มาจากแท็บกองทุนต้องเห็นแค่บทวิเคราะห์กองทุน                                                            | FE              |
| 2026-12-21 | Mock upstream สร้างฉบับจาก `house-view-strategies.json` (จัดกลุ่มตามงวดตามลำดับใน fixture), บทความจาก `getInsightDetail`, สินค้าจาก `getRelatedProducts` + กองทุนแนะนำ, นักวิเคราะห์ 3 คนแรก                                 | หน้าจอโหมด http เหมือนโหมด mock                                                                         | FE (mock เท่านั้น) |
| 2026-12-21 | Research โหมด http อ่านทั้งฟีดครั้งเดียว: รายงานทุกหน้า (`limit=200` ตาม cursor), หมวด และนักวิเคราะห์ พร้อมกัน ตัวกรองหมวด/ค้นหา/วันที่ และแท็บ Research หน้าหุ้น (ตาม `symbol`) ยังกรองใน browser ตัวกรองฝั่ง server มีไว้ใช้เมื่อรายงานเยอะขึ้น | หน้าจอเหมือนโหมด mock และรายงานตอนนี้มีหลักสิบ                                                               | FE              |
| 2026-12-21 | ฟีด Research โหลดเป็นก้อนเดียว ถ้ารายงาน หมวด หรือนักวิเคราะห์โหลดไม่ได้ ทั้งแท็บเป็น error                                                                                                                                     | เหมือนเดิม (เดิมฟีดเดียวมีทั้งรายงานและนักวิเคราะห์)                                                             | FE              |
| 2026-12-21 | รายงานแต่ละฉบับเปิด PDF ของตัวเอง `/api/v1/documents/{documentId}?disposition=inline` (แท็บใหม่) โหมด mock ยังเปิดไฟล์ตัวอย่างไฟล์เดียว                                                                                       | contract ส่ง `pdf` ต่อรายงาน                                                                            | FE              |
| 2026-12-21 | ชิปหมวดมาจาก `/insights/research-categories` ตามลำดับที่ส่งมา รายงานที่หมวดไม่อยู่ในรายการ (เช่น "Wealth Signal") แสดงใต้ "บทวิเคราะห์ทั้งหมด" เท่านั้น                                                                             | เหมือน fixture                                                                                         | FE              |
| 2026-12-21 | `publishedDate` แปลงกลับเป็น "dd/mm/yyyy" ปี พ.ศ. แบบที่ฟีดเดิมเก็บ หน้าจอจัดรูปวันที่เหมือนเดิม                                                                                                                                 | ไม่ต้องแก้ส่วนแสดงผลและตัวกรองวันที่                                                                          | FE              |
| 2026-12-21 | หน้า Insights กองทุนขอ `limit=8&offset=(หน้า-1)×8` หน้าที่เกินหน้าสุดท้ายแสดงหน้าสุดท้าย (ขอซ้ำ) วันที่แสดง "2 สิงหาคม 2569" กองทุนแนะนำแสดงเฉพาะ `symbol`                                                                          | เหมือนโหมด mock                                                                                        | FE              |
| 2026-12-21 | แถบ Insights กองทุนในแท็บ Mutual Fund คือหน้าแรกของรายการเดียวกัน (8 ใบ) ระหว่างโหลดโหมด http แถบว่างเหมือนธีมและ top performers (Q-IN-10)                                                                                 | fixture 8 ใบเท่ากับหน้าแรกของรายการ 80 ใบพอดี                                                             | FE (รอ BA/PO)   |
| 2026-12-21 | "บทวิเคราะห์อื่น" ของบทความใน Insights กองทุนกรองด้วย `strategyId` ของ `/insights/fund-insights` ทุกหน้า (`limit=50`) แทน fixture หน้าบทความรอทั้งบทความและรายการนี้ก่อนแสดง (skeleton)                                        | ต่อ fund insights แล้ว (แทนแถว `findMutualFundInsightByDetailId` ข้างบน)                                 | FE              |
| 2026-12-21 | Mock upstream: หมวดจาก `RESEARCH_CATEGORY_NAMES` (id เป็น slug ภาษาอังกฤษ เช่น `stock-report`), รายงานจาก `MOCK_RESEARCH` (PDF `doc-rr-<id>`), fund insights จากการ์ด 80 ใบที่หน้าเดิมแบ่งหน้า (`fundId` จาก symbol)       | หน้าจอโหมด http เหมือนโหมด mock                                                                         | FE (mock เท่านั้น) |
| 2026-12-21 | ปุ่ม "ดู PDF ฉบับเต็ม" ในหน้าบทความดาวน์โหลด PDF ของฉบับที่บทความอยู่ (BFF `StrategyView.edition.pdf`) ไฟล์เดียวกับปุ่มที่หัวกลุ่ม โหมด mock ดาวน์โหลดไฟล์ตัวอย่างชื่อเดียวกับหัวกลุ่ม                                                            | บทความไม่มี PDF ของตัวเอง (R-IN-01 ฉบับละหนึ่ง PDF) และปุ่มเดิมไม่ทำงาน                                         | FE              |

## Changelog

| Version | วันที่        | เปลี่ยนอะไร                                                                                                           | Breaking?                    |
| ------- | ---------- | ------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| 0.1.0   | 2026-12-14 | Draft แรก                                                                                                           | –                            |
| 0.1.1   | 2026-12-17 | ทุก field, parameter และ response header มี `description` ภาษาอังกฤษ + ภาษาไทย (conventions §2) เปลี่ยนเฉพาะคำอธิบาย      | ไม่                           |
| 0.2.0   | 2026-12-21 | `StrategySection.imageUrl`, `Analyst.photoUrl` รับ path ของ portal ได้ (`uri-reference`) · BFF `StrategyView.edition` | ไม่ (เพิ่ม field / ขยายรูปแบบ)   |
| 0.3.0   | 2026-12-21 | BFF `StrategyView.edition.pdf` (`DocumentRef`, required) — PDF ของฉบับสำหรับปุ่ม "ดู PDF ฉบับเต็ม"                         | ไม่ (BFF เพิ่ม field ผู้ใช้มีแค่ FE) |

## Sign-off (Upstream contract)

| บทบาท   | ชื่อ  | วันที่ | Version ที่ตกลง |
| ------- | --- | --- | ------------- |
| FE Lead |     |     |               |
| BE Lead |     |     |               |
