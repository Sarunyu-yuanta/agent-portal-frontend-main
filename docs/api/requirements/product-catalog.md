# API Requirement — Product Catalog (สินค้า, ข้อมูลตลาด, Advisory)

## 1. ข้อมูลเอกสาร

| หัวข้อ       | ค่า                                                                                                                                                                 |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Domain     | Product Catalog: ค้นหา/อันดับสินค้า, Structured (Global/Thai, Top Idea, Investment Solution), หุ้นกู้ไทย, Global Bond, กองทุนรวม, ข้อมูลตลาดหุ้น, Robo/Definit                   |
| Status     | Draft                                                                                                                                                              |
| Version    | 0.1                                                                                                                                                                |
| Owner (FE) | _ชื่อ_                                                                                                                                                               |
| Owner (BE) | _ชื่อ_                                                                                                                                                               |
| BA / PO    | _ชื่อ_                                                                                                                                                               |
| Jira Epic  | _KEY_                                                                                                                                                              |
| Contract   | [contracts/product-catalog.md](../contracts/product-catalog.md) · Swagger tag `Catalog`, `Structured products`, `Bonds`, `Mutual funds`, `Market data`, `Advisory` |
| อัปเดตล่าสุด  | 2026-12-14                                                                                                                                                         |

## 2. Business context

IC ใช้ Product Catalog หาสินค้ามาเสนอลูกค้า ดูรายละเอียดก่อนคุย แล้วกดจอง (Structured, หุ้นกู้) หรือส่ง Offer (ทุกประเภท) ต่อไปที่ domain Orders
domain นี้ **อ่านอย่างเดียว** การเขียนทั้งหมดอยู่ที่ Orders `productId` ที่ catalog ส่งมาจึงต้องเป็น id เดียวกับที่ Orders ใช้

ตอนนี้ข้อมูลเกือบทั้งหมดเป็น mock และส่วนใหญ่เป็น **ข้อความที่จัดรูปแล้ว** ("28.33%", "1 ปี 6 เดือน 24 วัน", "100,000 บาท | ทวีคูณ…") บางส่วนสร้างขึ้นเอง (กองทุนมีข้อมูลจริงกองเดียว, หุ้นทุกตัวใช้ข้อมูลของ CPALL) requirement นี้ระบุเฉพาะสิ่งที่หน้าจอแสดงจริง (ตรวจ UI เมื่อ 2026-12-14)

## 3. หน้าจอที่ใช้ข้อมูลนี้

| หน้าจอ                                                                      | Route                                                                                                               | อ้างอิง                                                                        |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| หน้าแรก: ค้นหา, แท็บ Recommended, หน้าอันดับสินค้า                                 | `/product-catalog`, `/product-trending/[groupId]`                                                                   | [api-by-page.md → Product Catalog](../api-by-page.md#product-catalog-หน้าแรก) |
| Structured: รายการ FCN, รายละเอียด, Thai FCN, Top Idea, Investment Solution | `/product-catalog/product`, `/product/[id]`, `/thai-structured/[theme]`, `/top-idea/…`, `/investment-solution/[id]` | [→ Structured Products](../api-by-page.md#structured-products)               |
| หุ้นกู้ไทย: แท็บ, หุ้นกู้รายตัว, หน้าบริษัท                                             | `/fixed-income/bond/[id]`, `/fixed-income/company/[id]`                                                             | [→ Fixed Income](../api-by-page.md#fixed-income-หุ้นกู้ไทย)                      |
| Global Bond: แท็บ, ทั้งหมด, หน้า issuer                                        | `/global-bond`, `/global-bond/[issuerId]`                                                                           | [→ Global Bond](../api-by-page.md#global-bond)                               |
| กองทุน: แท็บ, รายละเอียด, ธีม, กองทุนเด่น, ตัวกรอง, วางแผนภาษี                     | `/mutual-fund/[fundId]`, `/mutual-fund/themes/[id]`, `/top-performers`, `/tools/…`                                  | [→ Mutual Fund](../api-by-page.md#mutual-fund)                               |
| หุ้น: แท็บ Stock, หน้าดัชนี/sector, หุ้นรายตัว, DR, ETF                             | `/stock/[sectorId]`, `/stock/[symbol]`, `/stock/dr`, `/stock/etf`                                                   | [→ Stock](../api-by-page.md#stock-ดัชนี--sector--หุ้นรายตัว--dretf)               |
| Robo Advisory / Definit                                                    | `/robo-advisory?clientId=`, `/definit?clientId=`                                                                    | [→ Robo Advisory](../api-by-page.md#robo-advisory--definit)                  |

ฝั่งโค้ดตอนนี้: `src/features/catalog/api/catalog.api.ts` + `hooks/use-catalog.ts` และ lib ของแต่ละประเภทใน `src/features/catalog/*/lib/`

## 4. Data requirements

รายละเอียดทุก field อยู่ใน schema ของ contract (`openapi/upstream/components/catalog.yaml`) ตารางนี้สรุประดับกลุ่มและกฎที่ BE ต้องรู้

### 4.1 กติการ่วม

| #       | กฎ                                                                                                                                   |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| D-PC-01 | อัตรา/เปอร์เซ็นต์เป็นตัวเลขสเกล 0–100 (`28.33`), ราคา/NAV เป็น decimal string, เงินเป็น `Money`, วันที่เป็น ISO **ปี ค.ศ.** (mock ปน พ.ศ.)         |
| D-PC-02 | ห้ามส่งข้อความที่จัดรูปแล้ว ("ทุก 3 เดือน", "อีก 4 วัน", "1 ปี 6 เดือน") ส่งค่าดิบ (`couponFrequencyMonths: 3`, `subscription.start`, `maturityDate`) |
| D-PC-03 | `productId` ของสินค้าที่จอง/ส่ง Offer ได้ ต้องตรงกับ Orders (`ko-wmt`, `thai-big-data`, `fi-mqdc482b-0`, `gb-a1`, `fund-UGISFX-N`)           |
| D-PC-04 | สินค้า `CLOSED` ไม่อยู่ในรายการโดย default (ตอนนี้ FE ซ่อนเองจาก order book)                                                                 |

### 4.2 ตามกลุ่ม

| #       | กลุ่ม                             | ข้อมูลหลักที่หน้าจอแสดง                                                                                                                                                                                                                                                       | ระบบต้นทาง (เสนอ)                |
| ------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| D-PC-10 | ค้นหา                            | ชื่อ/รหัส/underlying ของ Global & Thai structured, หุ้นกู้ไทย, Global bond (หุ้นและกองทุนยังไม่อยู่ในช่องค้นหา) · ไม่พิมพ์ = ดูรายการของหมวดที่เลือก (20 ตัวแรก)                                                                                                                                | Product master                  |
| D-PC-11 | อันดับสินค้า                        | 6 กลุ่ม: ยอดขาย 7 วัน, จำนวนออเดอร์, % เทียบสัปดาห์ก่อน (หุ้น, กองทุน) หรือยอดจอง (สินค้าที่จองได้) + ธง Yuanta Highlight / CIO View + `productId` ของ Orders ไว้ต่อยอดจอง (book ที่ปิดแล้วไม่แสดง)                                                                                             | Sales analytics + Research      |
| D-PC-20 | FCN                             | underlying (ticker, ชื่อ, sector, โลโก้), issuer, คูปอง, งวดคูปอง, tenor, KO/Strike/KI, สกุลเงิน, ขั้นต่ำ, notional, วันเสนอขาย, tag (ใกล้เต็ม, คุ้มครองเงินต้น), **Top pick** (ชั้น 3 ใบในหน้าแรก)                                                                                         | Product master                  |
| D-PC-21 | Thai FCN                        | ธีม, BBG code 1–3, คูปอง p.a., KO type, KO/Strike/KI, tenor (เดือน), **ขั้นต่ำและ notional** (ตอนนี้ FE ใช้ค่าคงที่)                                                                                                                                                                | Product master                  |
| D-PC-22 | Top Idea                        | sector, ธีม, คำโปรย, คูปองสูงสุด, **รายการ productId ในธีม** (ตอนนี้ทุกธีมได้สินค้าชุดเดียวกัน)                                                                                                                                                                                        | Research + Product master       |
| D-PC-23 | Investment Solution             | ชื่อ, คำอธิบาย, รูป, ช่วงคูปอง (บางแพ็กเกจ), tenor, รายการ productId                                                                                                                                                                                                           | Research + Product master       |
| D-PC-30 | หุ้นกู้ไทย                          | symbol, ผู้ออก, ตลาดแรก/รอง, สถานะ, YTM, คูปอง, งวดคูปอง, วันครบกำหนด, อันดับเครดิตบริษัท (+outlook) และหุ้นกู้, ความเสี่ยง, มีประกันไหม, ประเภทผู้ลงทุน, ช่วงเปิดขาย, เอกสาร                                                                                                                  | Product master                  |
| D-PC-31 | บริษัทผู้ออกหุ้นกู้                     | ชื่อย่อ/เต็ม, โลโก้, คำอธิบาย, ประเภทผู้ลงทุน, ขั้นต่ำการจอง + ทวีคูณ (**ทุกบริษัท** — ตอนนี้มีจริง 3 ใน 8)                                                                                                                                                                                  | Product master                  |
| D-PC-32 | Global bond                     | ชื่อ, ISIN, สกุลเงิน, คูปอง, ราคา, yield, วันครบกำหนด, duration, Top pick, **เวลาอัปเดตราคา**                                                                                                                                                                                  | Product master + Market data    |
| D-PC-33 | Issuer ต่างประเทศ                | ชื่อย่อ + **ชื่อเต็ม** (ตาราง issuer แนะนำ), ticker, โลโก้, rating S&P/Moody's/Fitch แยก field, คำอธิบาย, ช่วงคูปอง/yield/ปีครบกำหนด, ธงแนะนำ                                                                                                                                      | Product master + Research       |
| D-PC-40 | กองทุน (รายการ)                  | symbol, ชื่อ, ความเสี่ยง (1–8, 8+), NAV + วันที่, เปลี่ยนแปลงรายวัน, ผลตอบแทน 1 ปี, sparkline, tag Pick/View/Highlight, หมวด, ประเภทลดหย่อน, ปันผล, active/passive, บลจ.                                                                                                             | Fund data                       |
| D-PC-41 | กองทุน (รายละเอียด)               | นโยบาย, ค่าธรรมเนียม (3 ตัวหลัก + ตาราง actual/max), ผลตอบแทน+ความผันผวน+max drawdown 9 ช่วง, ปันผลย้อนหลัง, holdings, สัดส่วนลงทุน, ข้อมูลกองทุน, ขั้นต่ำซื้อขาย, cut-off, T+n                                                                                                             | Fund data                       |
| D-PC-42 | NAV ย้อนหลัง                      | รายวันตั้งแต่ตั้งกอง (ตอนนี้ไม่มี endpoint และมีจริงกองเดียว)                                                                                                                                                                                                                        | Fund data                       |
| D-PC-43 | ธีมกองทุน / ตัวกรอง / ภาษี          | ธีม (ชื่อแท็บ, **หัวข้อ hero**, คำอธิบาย, รายการกอง), รายชื่อหมวดและ บลจ., เพดานลดหย่อน % และบาทของ RMF/TESG/TESGX                                                                                                                                                                | Fund data + Research            |
| D-PC-50 | ภาพรวมตลาด                      | สถานะตลาด, ดัชนี, Top gain/loss/pick, sector (+ **สัดส่วน market cap** ใช้กำหนดขนาดช่อง heatmap), DR/ETF (TH), ETF gain/loss (US)                                                                                                                                             | Market data                     |
| D-PC-51 | หุ้นรายตัว                         | ราคา, ช่วงวัน, volume, value, market cap, สถิติ (open, prev close, floor/ceiling, 52 สัปดาห์, P/E, P/B, ปันผล, margin, **turnover**, **free float (หุ้น)** …), กราฟ 7 ช่วง                                                                                                        | Market data                     |
| D-PC-52 | Depth                           | bid/offer 10 ระดับ, time & sales, volume by price                                                                                                                                                                                                                        | Market data                     |
| D-PC-53 | สินค้าที่อ้างอิงหุ้น / Corporate action | DR (แยก **ผู้ออก** และ DR ของ Yuanta), futures, structured/หุ้นกู้/กองทุนที่อ้างอิง; XD/XW/XR … พร้อมวันที่ เงินปันผล และ**ใบบันทึกรายการ** (Announce/Board/Book Closing Date, XD: Adjusted DPS, Operation Period, Source of Dividend, ราคา, Dividend Yield, Par) (ตอนนี้ทุกหุ้นได้ข้อมูลชุดเดียวกัน) | Product master + Market data    |
| D-PC-60 | Robo / Definit                  | ผู้ให้บริการ, ชื่อแผน, ระดับความเสี่ยง, ที่ว่าง/ทั้งหมด, ขั้นต่ำ, ระยะถือ, ปันผล, max drawdown, สไตล์, สัดส่วน, ค่าธรรมเนียม, **ความเหมาะสมกับลูกค้า**                                                                                                                                             | ผู้ให้บริการ Advisory + Suitability |

### 4.3 สิ่งที่ไม่อยู่ใน contract (ตรวจแล้วว่า UI ไม่ได้ใช้จริง)

- PDF FCN Presentation ที่สร้างในเบราว์เซอร์จากหน้าจอ (ไม่ต้องมี API)
- ปุ่มติดตามหุ้นกู้, ลิงก์การค้ำประกัน (ไม่มีการทำงาน)
- แท็บเลือกช่วงเวลาในหน้ากองทุนเด่น/ธีม/ตัวกรอง (ไม่เปลี่ยนข้อมูล), ลิงก์หนังสือชี้ชวน
- แท็บ TFEX ("ยังไม่ทำ"), แท็บ Technical/News และ Profile/Financials ของหุ้น ("เร็ว ๆ นี้"), ปุ่ม bookmark ของ Robo, ตัวกรอง Robo (ปิดด้วย flag)
- บทวิเคราะห์ (Research, Insights กองทุน) → domain Insights

## 5. Operations ที่ต้องการ

| #       | ต้องสามารถ…                                                                                                                                                                                                     | Tier                    | หมายเหตุ                                                                              |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------ |
| O-PC-01 | ค้นหาสินค้าข้ามประเภทที่ server                                                                                                                                                                                      | ตามการพิมพ์               | สูงสุด 20 รายการ                                                                       |
| O-PC-02 | ดึงอันดับสินค้าต่อหมวด                                                                                                                                                                                               | Daily                   |                                                                                      |
| O-PC-03 | ดึง FCN ตามโต๊ะ กรองคูปอง Top pick แบ่งหน้าแบบมีเลขหน้า (`offset` + `total`) และดึงตาม `ids`                                                                                                                           | Poll 1–5 นาที            | ใช้ประกอบหน้า Top Idea / Solution                                                      |
| O-PC-04 | ดึง FCN รายตัว                                                                                                                                                                                                   | On page open            |                                                                                      |
| O-PC-05 | ดึง Top Idea / Investment Solution (รายการและรายตัว)                                                                                                                                                             | Daily                   |                                                                                      |
| O-PC-06 | ดึงหุ้นกู้ไทย กรองบริษัท (หลายบริษัท)/ช่วงคูปอง (หลายช่วง)/ประเภทผู้ลงทุน/ความเสี่ยง/ตลาด แบ่งหน้าแบบมีเลขหน้า; รายชื่อบริษัทสำหรับตัวกรอง; รายตัว; บริษัท                                                                                   | Poll 1–5 นาที / On open  | ตัวกรองประเภทผู้ลงทุนต้องเป็นแบบ "มี" (PO เจอ PO/HNW)                                       |
| O-PC-07 | ดึง Global bond กรอง issuer/คูปอง/yield/ปีครบกำหนด/duration (สั้น ≤ 3 ปี, ยาว > 3 ปี) แบ่งหน้าแบบมีเลขหน้า; issuer                                                                                                        | Poll 1–5 นาที / On open  |                                                                                      |
| O-PC-08 | ดึงกองทุนกรองตามทุก attribute ของตัวกรอง เรียงตามผลตอบแทน 1 ปี แบ่งหน้า; รายตัว                                                                                                                                         | Daily                   | หลังประกาศ NAV                                                                        |
| O-PC-09 | ดึง NAV ย้อนหลังรายกอง                                                                                                                                                                                            | Daily                   | endpoint ใหม่                                                                         |
| O-PC-10 | ดึงธีมกองทุน, ตัวเลือกตัวกรอง, เพดานลดหย่อนภาษี                                                                                                                                                                        | Daily / Yearly          |                                                                                      |
| O-PC-11 | ดึงภาพรวมตลาด TH/US                                                                                                                                                                                             | Poll 30 วินาที (Q-PC-13)  |                                                                                      |
| O-PC-12 | ดึงสมาชิกดัชนี/sector เรียงตาม % แบ่งหน้า                                                                                                                                                                             | Poll 30 วินาที            | ตอนนี้ scroll ไม่สิ้นสุด                                                                   |
| O-PC-13 | ดึงหุ้นรายตัว, depth                                                                                                                                                                                               | Poll 5 วินาทีขณะเปิดหน้า    |                                                                                      |
| O-PC-14 | ดึงกราฟราคา 7 ช่วง                                                                                                                                                                                               | 1D poll 60 วินาที         |                                                                                      |
| O-PC-15 | ดึงสินค้าที่อ้างอิงหุ้น และ corporate action ตามช่วงวันที่                                                                                                                                                                  | Daily (futures 30 วินาที) |                                                                                      |
| O-PC-16 | ดึงรายการ DR / ETF กรอง issuer และประเทศ                                                                                                                                                                        | Poll 30 วินาที            | ตอนนี้สองหน้าใช้รายการเดียวกัน                                                             |
| O-PC-17 | ดึงแผน Robo/Definit พร้อมผลความเหมาะสมกับลูกค้าที่เลือก                                                                                                                                                                | Daily                   |                                                                                      |
| O-PC-18 | ดาวน์โหลดเอกสารสินค้า: หุ้นกู้ (Fact Sheet, Presentation), Structured (Presentation, Term Sheet, Prospectus, Risk Disclosure, KFS, ใบจอง XLSX — รายไฟล์และทั้งชุด), Global bond (Factsheet, Term Sheet), แผน Robo/Definit | On click                | `GET /v1/documents/{id}/content` (conventions §15) ตอนนี้ปุ่มทั้งหมดกดไม่ได้หรือเป็น `alert()` |

## 6. Non-functional requirements

| เรื่อง    | ค่า                                                                                                       |
| ------- | -------------------------------------------------------------------------------------------------------- |
| Latency | รายการ p95 ≤ 500 ms · หุ้นรายตัว/depth p95 ≤ 300 ms · ค้นหา p95 ≤ 300 ms                                     |
| ปริมาณ   | FCN ~หลักร้อย (หน้าจอบอก 328) · กองทุน ~หลักพัน · สมาชิก SET ~600+ · Global bond ~หลักร้อย                        |
| ความสด  | ข้อมูลตลาดดีเลย์ได้ไม่เกิน _BE/Compliance ระบุ_ (realtime หรือ delayed 15 นาที) · ทุก response มี `asOf`/`updatedAt` |
| ช่วงเวลา | 24/7 สำหรับข้อมูลสินค้า · ข้อมูลตลาดตามเวลาทำการ                                                                |

## 7. Security และสิทธิ์การเข้าถึง

- ข้อมูลสินค้าไม่ใช่ PII ทุก IC เห็นเหมือนกัน ยกเว้น `/v1/advisory-plans?clientId=` ที่ต้องตรวจว่าลูกค้าอยู่ใน book ของ IC (403)
- ข้อมูลตลาดอาจมีเงื่อนไข license ของผู้ให้ข้อมูล (ห้ามแสดงต่อภายนอก / ต้องแสดงดีเลย์) — Q-PC-17

## 8. Business rules และ validation

| #       | กฎ                                                                                              | ใครบังคับ |
| ------- | ----------------------------------------------------------------------------------------------- | ------- |
| R-PC-01 | สินค้าที่ปิดแล้วไม่แสดงในรายการ และไม่มีปุ่มจอง                                                            | BE + FE |
| R-PC-02 | ปุ่มจองแสดงเฉพาะหุ้นกู้ที่ `status = OPEN` (UPCOMING แสดงแต่จองไม่ได้)                                     | FE      |
| R-PC-03 | Global bond ทุกตัวจองผ่าน Portal ได้ (ตอนนี้ 9 ใน 15 แถวเปิดลิงก์ภายนอกแทน)                              | BE      |
| R-PC-04 | ความเหมาะสมของแผน Advisory ตัดสินที่ BE ตามกฎ Compliance (ตอนนี้ FE hard-code `RISK_PROFILE_CEILING`) | BE      |
| R-PC-05 | `%` บนการ์ดกองทุนคือผลตอบแทน 1 ปี (`return1yPct`) ตรงกับหัวข้อ "1-year performance" (Q-PC-10)          | FE + BE |
| R-PC-06 | หน้าที่แสดงจำนวน ("N funds", "1–10 of 84") ต้องได้ `page.total` เสมอ (`CountedPageInfo`)             | BE      |

## 9. Open questions for Backend

| #       | คำถาม                                                                                 | ทำไมสำคัญ                                                                                   | สมมติฐานใน draft                                                   | ผู้ตอบ (บทบาท) | ชื่อ / Jira        | กำหนดตอบ | คำตอบ                                | สถานะ    |
| ------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- | ------------ | ---------------- | -------- | ------------------------------------ | -------- |
| Q-PC-01 | ข้อมูลสินค้า (Structured, หุ้นกู้) มาจากระบบไหน มี product master กลางไหม                      | ทั้ง domain ขึ้นกับคำตอบนี้                                                                       | มี product master กลาง                                             | BE           |                  |          |                                      | Open     |
| Q-PC-02 | `productId` ของ catalog กับ Orders เป็นชุดเดียวกันได้ไหม                                    | จองจากหน้าสินค้าได้ตรง                                                                         | ได้                                                                | BE           |                  |          |                                      | Open     |
| Q-PC-03 | tenor ของ FCN มีค่าเดียวไหม (mock การ์ด 6 เดือน หน้ารายละเอียด 12 เดือน)                      | ข้อมูลขัดกัน                                                                                   | ค่าเดียว `tenorMonths`                                              | BE           |                  |          |                                      | Open     |
| Q-PC-04 | KO type ของ Thai FCN มีค่าอะไรบ้าง                                                       | ทำเป็น enum                                                                                 | ข้อความอิสระ                                                        | BE           |                  |          |                                      | Open     |
| Q-PC-05 | ชื่อและ sector ของ underlying และ issuer ของ FCN มีในระบบไหม                             | ตอนนี้ FE hard-code                                                                          | มี                                                                 | BE           |                  |          |                                      | Open     |
| Q-PC-06 | ใครเลือกสินค้าเข้า Top Idea / Investment Solution และอัปเดตบ่อยแค่ไหน                        | ตอนนี้ทุกธีมได้สินค้าเดียวกัน                                                                       | ทีม Research กำหนด `productIds`                                    | BA/PO        |                  |          |                                      | Open     |
| Q-PC-07 | ประเภทผู้ลงทุนของหุ้นกู้มีค่าอะไรบ้าง (PO, HNW, II, AI …)                                       | ตัวกรอง                                                                                     | ข้อความ                                                            | BE           |                  |          |                                      | Open     |
| Q-PC-08 | เอกสารสินค้า (factsheet, term sheet, prospectus, KFS, เอกสารแผน Robo) เก็บที่ไหน ใครอัปโหลด | ปุ่มเอกสารทั้งหมดตอนนี้กดไม่ได้                                                                    | BE ส่งเป็น `DocumentRef` + ดาวน์โหลดผ่าน `/v1/documents/{id}/content` | BE           |                  |          |                                      | Open     |
| Q-PC-09 | ข้อมูลกองทุนมาจาก vendor ไหน (เช่น Morningstar, ระบบ บลจ.) ครอบคลุมกี่กอง                    | ตอนนี้มีจริงกองเดียว                                                                            | vendor ข้อมูลกองทุน                                                  | BE           |                  |          |                                      | Open     |
| Q-PC-10 | การ์ดกองทุนควรแสดงผลตอบแทนช่วงไหน                                                        | label กับตัวเลขไม่ตรงกัน                                                                       | 1 ปี                                                               | BA/PO        | ผู้ใช้ (2026-12-22) |          | 1 ปี ตามหัวข้อการ์ด "1-year performance" | Answered |
| Q-PC-11 | ธง Pick / View / Highlight ของกองทุน ใครกำหนด                                          | tag บนการ์ด                                                                                 | ทีม Research                                                       | BA/PO        |                  |          |                                      | Open     |
| Q-PC-12 | เพดานลดหย่อน RMF/TESG/TESGX (% และบาท) ใครดูแล อัปเดตปีละครั้งไหม                           | mock ใช้ตามกฎหมายปีภาษี 2026 (RMF 30%/500,000 บาท, TESG และ TESGX 30%/300,000 บาท) ยังไม่ได้ยืนยัน | BE เก็บเป็นตาราง                                                    | Compliance   |                  |          |                                      | Open     |
| Q-PC-13 | ข้อมูลตลาดมาทาง feed realtime (streaming) ไหม หรือ poll                                  | ราคา, depth, time & sales                                                                  | poll 5–30 วินาที ถ้ามี feed ค่อยเปลี่ยนเป็น SSE                           | BE           |                  |          |                                      | Open     |
| Q-PC-14 | สถานะการซื้อขายของหุ้น (UI มี 9 ค่า) และสถานะตลาดมีค่าอะไรบ้าง                                 | ป้ายบนหน้าหุ้น                                                                                 | ตาม SET                                                           | BE           |                  |          |                                      | Open     |
| Q-PC-15 | กฎความเหมาะสมของแผน Robo/Definit กับ risk profile ลูกค้า                                 | ตอนนี้ hard-code ใน FE                                                                       | BE ตัดสินตามกฎ Compliance                                           | Compliance   |                  |          |                                      | Open     |
| Q-PC-16 | ยอดขาย 7 วันและธง Highlight / CIO View ในอันดับสินค้ามาจากไหน                              | ตอนนี้เป็นค่าสมมติ                                                                              | Sales analytics + Research                                        | BE + BA/PO   |                  |          |                                      | Open     |
| Q-PC-17 | เงื่อนไข license ของข้อมูลตลาด (realtime/delayed, การแสดงผล)                              | ต้องแสดงคำเตือนหรือดีเลย์ไหม                                                                    | delayed ได้                                                        | Compliance   |                  |          |                                      | Open     |
| Q-PC-18 | Turnover ใน Advance Data ต่างจาก value ของวันอย่างไร                                     | UI แสดงทั้งสองค่า                                                                             | มูลค่าซื้อขายตามนิยามตลาด ส่งเป็น `stats.turnover`                       | BE           |                  |          |                                      | Open     |

## 10. Out of scope

- การจองและส่ง Offer (domain Orders)
- บทวิเคราะห์ / Research / Insights กองทุน (domain Insights)
- TFEX, Technical/News, ข้อมูลบริษัท (Profile/Financials) — UI ยังไม่ทำ
- การเปิดบัญชี/เปลี่ยนแผน Robo/Definit (ลิงก์ออกไปเว็บ Yuanta)
- ตัวกรองในหน้า Top Idea / Investment Solution: ซ่อนไว้จนกว่าจะมี design (ยังไม่รู้ว่ากรองอะไร) เมื่อได้ design ค่อยเพิ่ม parameter ใน contract

## 11. Sign-off

| บทบาท      | ชื่อ  | วันที่ | ผล  |
| ---------- | --- | --- | --- |
| FE Lead    |     |     |     |
| BE Lead    |     |     |     |
| BA / PO    |     |     |     |
| Compliance |     |     |     |
