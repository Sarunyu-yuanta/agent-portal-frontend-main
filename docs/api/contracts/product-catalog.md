# API Contract — Product Catalog

## ข้อมูลเอกสาร

| หัวข้อ             | ค่า                                                                                                                                                                                             |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Domain           | Product Catalog (ค้นหา/อันดับ, Structured, หุ้นกู้, กองทุน, ข้อมูลตลาด, Advisory) — อ่านอย่างเดียว                                                                                                          |
| Status           | Draft                                                                                                                                                                                          |
| Upstream version | 0.1.0                                                                                                                                                                                          |
| BFF version      | 0.1.0                                                                                                                                                                                          |
| Requirement      | [requirements/product-catalog.md](../requirements/product-catalog.md)                                                                                                                          |
| Swagger UI       | `/api-docs` → tag **Catalog**, **Structured products**, **Bonds**, **Mutual funds**, **Market data**, **Advisory** (ทั้ง Upstream และ BFF)                                                       |
| OpenAPI (ไฟล์)    | `upstream/paths/catalog.yaml` · `upstream/components/catalog.yaml` · `upstream/examples/catalog.yaml` · `bff/paths/catalog.yaml` · `bff/components/catalog.yaml` · `bff/examples/catalog.yaml` |
| Base URL         | Dev: _รอ BE_ · UAT: _รอ BE_ · Prod: _รอ BE_                                                                                                                                                    |

## Upstream endpoints (Backend implement)

ทุก endpoint เป็น `GET` ใช้ Bearer token รายการทั้งหมดไม่รวมสินค้า `CLOSED` เว้นแต่ขอ

| Path                                            | Summary                                                          | Tier            | Requirement |
| ----------------------------------------------- | ---------------------------------------------------------------- | --------------- | ----------- |
| `/v1/product-search?q=&category=`               | ค้นหาสินค้าที่จองได้ข้ามโต๊ะ (≤ 20) ไม่มี `q` = ดูทั้งหมวด                    | ตามการพิมพ์       | O-PC-01     |
| `/v1/product-rankings?category=`                | อันดับสินค้า (SALES / FILL)                                          | Daily           | O-PC-02     |
| `/v1/structured-products?desk=&couponMin=&ids=` | FCN Global / Thai · `topPick` · `offset` + `total`               | Poll 1–5 นาที    | O-PC-03     |
| `/v1/structured-products/{productId}`           | FCN รายตัว                                                        | On open         | O-PC-04     |
| `/v1/top-ideas`, `/v1/top-ideas/{ideaId}`       | Top Idea + `productIds`                                          | Daily           | O-PC-05     |
| `/v1/investment-solutions`, `/{solutionId}`     | Investment Solution + `productIds`                               | Daily           | O-PC-05     |
| `/v1/fixed-income-bonds?market=&issuerId=&…`    | หุ้นกู้ไทย · `issuerId` และ `couponBand` หลายค่า · `offset` + `total` | Poll 1–5 นาที    | O-PC-06     |
| `/v1/fixed-income-bonds/{bondId}`               | หุ้นกู้ไทยรายตัว                                                      | On open         | O-PC-06     |
| `/v1/fixed-income-issuers`                      | บริษัทผู้ออกทั้งหมด (ตัวเลือกของตัวกรอง)                                  | Daily           | O-PC-06     |
| `/v1/fixed-income-issuers/{issuerId}`           | บริษัทผู้ออก                                                         | On open         | O-PC-06     |
| `/v1/global-bonds?issuerId=&topPick=&…`         | Global bond · `durationMin`/`durationMax` · `offset` + `total`   | Poll 1–5 นาที    | O-PC-07     |
| `/v1/global-bond-issuers`, `/{issuerId}`        | Issuer ต่างประเทศ                                                 | Daily / On open | O-PC-07     |
| `/v1/funds?category=&taxSavingType=&…&sort=`    | กองทุน (การ์ด, ตัวกรอง, ภาษี)                                        | Daily           | O-PC-08     |
| `/v1/funds/{fundId}`                            | กองทุนรายตัว                                                       | Daily           | O-PC-08     |
| `/v1/funds/{fundId}/nav-history?from=`          | NAV ย้อนหลัง                                                       | Daily           | O-PC-09     |
| `/v1/fund-themes`, `/{themeId}`                 | ธีมกองทุน                                                          | Daily           | O-PC-10     |
| `/v1/fund-filter-options`                       | หมวด + บลจ. ของตัวกรอง                                            | Daily           | O-PC-10     |
| `/v1/tax-saving-rules?taxYear=`                 | เพดานลดหย่อน RMF/TESG/TESGX                                       | Yearly          | O-PC-10     |
| `/v1/markets/{market}/overview`                 | แท็บ Stock TH/US                                                  | Poll 30 วิ       | O-PC-11     |
| `/v1/market-indices/{indexId}/constituents`     | หน้าดัชนี + สมาชิก                                                   | Poll 30 วิ       | O-PC-12     |
| `/v1/market-sectors/{sectorId}/constituents`    | หน้า sector + สมาชิก                                               | Poll 30 วิ       | O-PC-12     |
| `/v1/securities/{symbol}`                       | หุ้นรายตัว: ราคา + สถิติ                                              | Poll 5 วิ        | O-PC-13     |
| `/v1/securities/{symbol}/depth`                 | Bid/offer, time & sales, volume by price                         | Poll 5 วิ        | O-PC-13     |
| `/v1/securities/{symbol}/price-series?range=`   | กราฟราคา                                                         | 1D poll 60 วิ    | O-PC-14     |
| `/v1/securities/{symbol}/related-products`      | DR, futures, สินค้าที่อ้างอิง (เป็น id)                                 | Daily           | O-PC-15     |
| `/v1/securities/{symbol}/corporate-actions`     | XD/XW/XR … ตามช่วงวันที่                                             | Daily           | O-PC-15     |
| `/v1/depositary-receipts`, `/v1/etfs`           | DR / ETF กรอง issuer, ประเทศ                                     | Poll 30 วิ       | O-PC-16     |
| `/v1/advisory-plans?type=&clientId=`            | แผน Robo/Definit + `suitability`                                 | Daily           | O-PC-17     |
| `/v1/documents/{documentId}/content`            | ไฟล์เอกสารสินค้า (endpoint กลาง, conventions §15)                   | On click        | O-PC-18     |

## BFF endpoints (FE implement)

**ส่วนใหญ่ส่งต่อรูปร่างจาก upstream ตรง ๆ** (schema และตัวอย่างใน Swagger อ้างไฟล์เดียวกัน) path ของ BFF คือ `/api/v1/catalog/…` สำหรับสินค้า และ `/api/v1/markets|market-indices|market-sectors|securities|depositary-receipts|etfs|advisory-plans` สำหรับตลาดและ Advisory

endpoint ที่ BFF **รวมข้อมูล** (มี `unavailable`):

| BFF path                                          | Upstream ที่เรียก                                                                                               | แทนที่ใน FE                                                        |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| `/api/v1/catalog/product-rankings`                | `/v1/product-rankings` + `/v1/order-books` (เติม `fill` ตาม `productId`, ตัด book ที่ปิด, เรียงกลุ่ม FILL ตามยอดจอง) | `useProductTrendingGroups`, `useTrendingBooks`                   |
| `/api/v1/catalog/top-ideas/{ideaId}`              | `/v1/top-ideas/{id}` + `/v1/structured-products?ids=`                                                        | `useTopIdeaProducts`                                             |
| `/api/v1/catalog/investment-solutions/{id}`       | `/v1/investment-solutions/{id}` + `/v1/structured-products?ids=`                                             | `INVESTMENT_SOLUTION_DETAIL_PRODUCTS`                            |
| `/api/v1/catalog/fixed-income-issuers/{issuerId}` | `/v1/fixed-income-issuers/{id}` + `/v1/fixed-income-bonds?issuerId=` (ตลาดแรกและรอง)                         | `useFixedIncomeCompanyDetail`                                    |
| `/api/v1/catalog/global-bond-issuers/{issuerId}`  | `/v1/global-bond-issuers/{id}` + `/v1/global-bonds?issuerId=` + `/v1/global-bond-issuers?recommended=true`   | `useGlobalBondIssuer`, `DETAIL_RECOMMENDED_CARDS`                |
| `/api/v1/catalog/fund-themes/{themeId}`           | `/v1/fund-themes/{id}` + `/v1/funds?ids=`                                                                    | `useMutualFundTheme`                                             |
| `/api/v1/securities/{symbol}/related-products`    | `/v1/securities/{symbol}/related-products` + รายการสินค้าตาม `ids`                                             | `useStockRelatedProducts`                                        |
| `/api/v1/documents/package?ids=` (ZIP)            | `/v1/documents/{id}/content` ทีละไฟล์ แล้ว BFF รวมเป็น ZIP                                                       | `alert()` ใน `PackageFilesModal`, ปุ่ม Download documents ของ Robo |

ยอดจอง/ยืนยันบนหน้า FCN และหุ้นกู้ ยังมาจาก Orders (`/api/v1/order-books/{productId}`) ไม่ซ้ำใน catalog

## Error codes เฉพาะ domain

ไม่มี code ใหม่ ใช้ `PRODUCT_NOT_FOUND` (404) เพิ่มใน catalog กลาง และ `CLIENT_NOT_IN_BOOK` (403) สำหรับ `advisory-plans?clientId=`

| code                 | status | เมื่อไร                        | หน้าจอทำอะไร      |
| -------------------- | ------ | ---------------------------- | ---------------- |
| `PRODUCT_NOT_FOUND`  | 404    | id สินค้า/หุ้น/กองทุนไม่มีอยู่        | หน้า not-found    |
| `CLIENT_NOT_IN_BOOK` | 403    | ขอความเหมาะสมของลูกค้านอก book | กลับไปเลือกลูกค้าใหม่ |

## Flow สำคัญ

### หน้า Top Idea (aggregate)

```mermaid
sequenceDiagram
  participant FE as Portal (browser)
  participant BFF
  participant BE as Backend
  FE->>BFF: GET /api/v1/catalog/top-ideas/energy
  BFF->>BE: GET /v1/top-ideas/energy
  BE-->>BFF: { productIds: [ko-wmt, sp-msft-orcl] }
  BFF->>BE: GET /v1/structured-products?ids=ko-wmt,sp-msft-orcl
  BE-->>BFF: 200
  BFF-->>FE: { idea, products, unavailable: [] }
  FE->>BFF: GET /api/v1/order-books/ko-wmt (Orders — แถบยอดจอง)
```

### หน้าหุ้นรายตัว (poll ขณะเปิดหน้า)

```mermaid
sequenceDiagram
  participant FE as Portal (browser)
  participant BFF
  participant BE as Backend
  FE->>BFF: GET /api/v1/securities/CPALL
  FE->>BFF: GET /api/v1/securities/CPALL/price-series?range=1D
  loop ทุก 5 วินาที ขณะแท็บเปิดอยู่
    FE->>BFF: GET /api/v1/securities/CPALL
    FE->>BFF: GET /api/v1/securities/CPALL/depth
  end
  Note over FE,BE: ถ้า BE มี feed realtime (Q-PC-13) เปลี่ยนเป็น SSE แบบ Orders ได้
```

## Decision log

| วันที่        | การตัดสินใจ                                                                                                                      | เหตุผล                                                          | ผู้ตัดสินใจ            |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------- | ------------------ |
| 2026-12-14 | BFF ส่งต่อรูปร่างของ upstream ตรง ๆ สำหรับข้อมูล catalog (ยกเว้น aggregate 7 ตัว) และใช้ schema/ตัวอย่างชุดเดียวกัน                           | อ่านอย่างเดียว ไม่มีการคำนวณ แยกสองชุดจะเพิ่มงานโดยไม่ได้อะไร            | FE                 |
| 2026-12-14 | อัตรา/เปอร์เซ็นต์เป็นตัวเลข, ราคาเป็น decimal string, ไม่มีข้อความจัดรูป                                                                   | mock ปัจจุบันจัดรูปแล้ว ทำให้กรอง/เรียงที่ server ไม่ได้ และแปลภาษาไม่ได้    | FE                 |
| 2026-12-14 | Top Idea / Investment Solution ส่ง `productIds` แล้ว BFF ดึงสินค้าตาม `ids`                                                         | ตอนนี้ไม่มีความสัมพันธ์จริง (ทุกธีมได้สินค้าเดียวกัน)                         | FE (รอ BA/PO)      |
| 2026-12-14 | ความเหมาะสมของแผน Advisory คำนวณที่ BE (`suitability`)                                                                           | เป็นกฎ Compliance ไม่ควรอยู่ใน FE                                  | FE (รอ Compliance) |
| 2026-12-14 | ข้อมูลตลาดใช้ poll (5–30 วิ) ไปก่อน                                                                                                 | ยังไม่รู้ว่ามี feed realtime ไหม (Q-PC-13)                           | FE                 |
| 2026-12-14 | ไม่ใส่ ปุ่มติดตาม, TFEX, Technical/News, Profile/Financials                                                                         | UI ยังไม่ทำงานจริง (no-op / เร็ว ๆ นี้)                              | FE                 |
| 2026-12-14 | เอกสารสินค้าส่งเป็น `documents: DocumentRef[]` (หุ้นกู้, Structured รายตัว, Global bond, แผน Advisory) และดาวน์โหลดผ่าน API               | ปุ่มมีอยู่ใน UI แต่ไม่มีไฟล์ให้ API ทำให้ใช้ได้ (ผู้ใช้ขอให้ PDF ทุกตัวมี API)     | FE                 |
| 2026-12-14 | Swagger UI โหลด spec ที่ bundle ฝั่ง server (`/api-docs/bundle/…`)                                                                 | ให้ Swagger resolve `$ref` ข้ามไฟล์เองใช้เวลา ~30 วินาทีเมื่อมี catalog | FE                 |
| 2026-12-14 | FCN, หุ้นกู้ไทย, Global bond ใช้เลขหน้า (`offset`) และ `page.total` บังคับ (`CountedPageInfo`) รวมถึงกองทุนและสมาชิกดัชนี/sector ที่แสดงจำนวน | หน้าจอมีเลขหน้า/ขนาดหน้า และแสดง "x–y of N" (conventions §4)       | FE                 |
| 2026-12-14 | ตัวกรองหุ้นกู้ไทยรับหลายบริษัทและหลายช่วงคูปอง (`couponBand`) แทน min/max เดียว                                                           | ตรงกับตัวกรองจริงที่เลือกได้หลายค่า                                    | FE                 |
| 2026-12-14 | DR ในสินค้าที่อ้างอิงหุ้นใช้ `RelatedDr` (มี `issuer`, `issuedByYuanta`) ทั้ง upstream และ BFF                                             | แท็บแยก DR ของ Yuanta ออกจาก DR อื่น                              | FE                 |

## Changelog

| Version | วันที่        | เปลี่ยนอะไร                                                                                                                                                                                                                                                                                                                                 | Breaking?                                                                                                                           |
| ------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 0.1.0   | 2026-12-14 | Draft แรก                                                                                                                                                                                                                                                                                                                                 | –                                                                                                                                   |
| 0.2.0   | 2026-12-14 | ตรวจครบทุกหน้า: ค้นหาแบบไม่พิมพ์, `RankingItem.productId`, `topPick`, `offset` + `CountedPageInfo`, `/v1/fixed-income-issuers`, `couponBand`, `durationMin/Max`, `GlobalBond.updatedAt`, `GlobalBondIssuer.fullName`, `FundTheme.heroTitle`, `SectorQuote.weightPct`, `stats.turnover`/`freeFloatShares`, `RelatedDr`, `CorporateAction.record` | **ใช่** (paging เปลี่ยนจาก `cursor` เป็น `offset`; `issuerId` เป็น array; `couponMin/Max` ของหุ้นกู้ไทยเปลี่ยนเป็น `couponBand`; field บังคับใหม่) |

## Sign-off (Upstream contract)

| บทบาท   | ชื่อ  | วันที่ | Version ที่ตกลง |
| ------- | --- | --- | ------------- |
| FE Lead |     |     |               |
| BE Lead |     |     |               |
