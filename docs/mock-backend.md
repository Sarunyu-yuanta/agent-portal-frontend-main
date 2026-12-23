# Mock Backend — Backend ปลอมที่ทำงานเหมือนของจริง

ใช้ตอนที่ Backend จริงยังไม่มี ให้ Portal ทำงานครบลูปด้วยข้อมูลปลอม และเมื่อ API จริงมา ให้เปลี่ยนแค่ URL

```
หน้าจอ ──HTTP──▶ BFF /api/v1 ──HTTP──▶ Mock Backend /mock-be/v1/... ──▶ Mock DB (.mock-db/*.json)
                                       (ตาม Upstream contract)          (เริ่มจาก src/mocks)
         ◀──SSE── BFF ◀──webhook (HMAC)── Mock Backend  (สถานะคำสั่งซื้อ, ลูกค้าทำแบบฟอร์มเสร็จ)
```

## เปิดใช้งาน (บนเครื่อง)

**เปิดอยู่แล้วเป็นค่าเริ่มต้น:** `npm run dev` อ่าน `.env.development` (commit ไว้ใน repo) ซึ่งตั้งค่าครบลูปไว้แล้ว

```bash
NEXT_PUBLIC_API_MODE=http
NEXT_PUBLIC_API_BASE_URL=/api/v1
UPSTREAM_MODE=http
UPSTREAM_BASE_URL=http://localhost:3000/mock-be/v1
MOCK_BE_ENABLED=true
MOCK_DB_DIR=.mock-db
WEBHOOK_SECRETS=whsec_dev_only_not_a_secret
MOCK_BE_WEBHOOK_URL=http://localhost:3000/api/v1/webhooks/backend
```

- ใช้ port อื่น: แก้ port ใน `UPSTREAM_BASE_URL` และ `MOCK_BE_WEBHOOK_URL` ใน `.env.local`
- กลับไปใช้ fixture ในหน้าจอตรง ๆ (โหมดเดิม): ใส่ `NEXT_PUBLIC_API_MODE=mock` ใน `.env.local`
- `next build` / `next start` / Vercel ไม่อ่านไฟล์นี้ ต้องตั้ง env เอง
- login ด้วยรหัสพนักงานอะไรก็ได้ (เช่น `100234`) และรหัสผ่านอะไรก็ได้ (หน้าจอบังคับ 8 ตัวขึ้นไป) ยกเว้น `wrong-password` = รหัสผิด และรหัสพนักงาน `999423` = บัญชีถูกล็อก
- ข้อมูลที่สร้าง/แก้/ลบ (โน้ต, การจอง, ยกเลิก, proposal, requirement request, หลักฐาน, acknowledge alert) อยู่ใน `.mock-db/` และยังอยู่หลัง restart
- ล้างข้อมูลกลับเป็นค่าตั้งต้น: `curl -X POST http://localhost:3000/mock-be/reset`

## ยิง API ตรง ๆ

ทุก path ตาม Upstream contract โดยขึ้นต้นด้วย `/mock-be/v1`

**ผ่าน Swagger:** เปิด `/api-docs` → "Upstream API" → เลือก server `/mock-be/v1` → **Authorize** ใส่ `mock-token` → "Try it out"
(token คงที่ `mock-token` = IC รหัส `100234` ใช้ได้เฉพาะ Mock Backend)

```bash
# ใช้ token คงที่ก็ได้: TOKEN=mock-token
# หรือขอ token แบบ sign-in ของ mock (ของจริงใช้ระบบกลางของ Dev)
TOKEN=$(curl -s -X POST http://localhost:3000/mock-be/v1/auth/token \
  -H 'Content-Type: application/json' \
  -d '{"employeeId":"100234","password":"correct-horse"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).accessToken')

curl -s http://localhost:3000/mock-be/v1/me -H "Authorization: Bearer $TOKEN"
curl -s 'http://localhost:3000/mock-be/v1/clients?limit=5' -H "Authorization: Bearer $TOKEN"

# สร้างโน้ต
curl -s -X POST http://localhost:3000/mock-be/v1/notes \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -H "Idempotency-Key: $(uuidgen)" \
  -d '{"clientIds":["110001"],"title":"โทรกลับ","body":"","reminderDate":null}'
```

## ทำงานอย่างไร

| ส่วน                | ไฟล์                                                                      | หน้าที่                                                                                                                     |
| ------------------ | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| ประตู HTTP          | `src/app/mock-be/v1/[...path]/route.ts`, `src/server/be/mock/gateway.ts` | แปลง HTTP เป็น request ของ mock แล้วตอบกลับ (JSON, Problem JSON, 204, ไฟล์ + `Range`) ปิดอยู่ถ้าไม่ตั้ง `MOCK_BE_ENABLED=true`      |
| Route ของแต่ละโดเมน | `src/server/be/mock/<domain>.ts`                                         | logic ของ Backend ปลอม (validation, error code, โควตา, idempotency) ทุก response ถูกตรวจกับ spec ใน `mock.contract.test.ts` |
| Mock DB            | `src/server/be/mock/db.ts`                                               | ตารางที่เขียนได้ (`notes`, `orders`, `risk-alert-acks`, `auth-tokens`) เริ่มจาก `src/mocks` เขียนลงไฟล์หลังทุกการเปลี่ยน             |
| งานที่เกิดเองตามเวลา  | `src/server/be/mock/orders-state.ts`                                     | back office รับ/ตอบคำสั่งซื้อ และลูกค้าทำแบบฟอร์มเสร็จ แล้วส่ง webhook มาที่ BFF หลัง restart งานที่ค้างจะเริ่มต่อ                           |

**เพิ่มข้อมูลที่เขียนได้ในโดเมนใหม่:** ประกาศตารางด้วย `mockTable("<ชื่อ>", () => ค่าตั้งต้น)` แล้วเรียก accessor ทุกครั้งที่ใช้
(อย่าเก็บข้อมูลไว้ในตัวแปรระดับ module เพราะจะไม่ถูกบันทึกและ route แต่ละตัวอาจเห็นคนละชุด)

## เมื่อ Backend จริงมา

1. ตั้ง `UPSTREAM_BASE_URL` เป็น URL ของ Backend จริง และ `WEBHOOK_SECRETS` เป็นค่าที่ตกลงกับ BE
2. ลบ `MOCK_BE_ENABLED`, `MOCK_DB_DIR`, `MOCK_BE_WEBHOOK_URL`
3. ไม่ต้องแก้โค้ดของ BFF หรือหน้าจอ เพราะ BFF เรียก Mock Backend ผ่าน HTTP ด้วยโค้ดชุดเดียวกับที่จะเรียกของจริง (`src/server/be/http.ts`)

## ข้อจำกัด

- **Sign-in:** `/mock-be/v1/auth/*` เป็นของ mock เท่านั้น (ไม่อยู่ใน contract) ของจริงใช้ระบบกลางของ Dev (Q-AU-08)
- **บน Vercel:** เขียนไฟล์ถาวรไม่ได้ ถ้าเปิด `MOCK_BE_ENABLED` บน Vercel ข้อมูลจะอยู่ใน memory ของแต่ละ instance และหายเมื่อ instance ใหม่ขึ้น
  (ถ้าต้องการให้คงอยู่ ต้องเปลี่ยนที่เก็บเป็น Redis ซึ่งยังไม่ได้ทำ)
- **ความปลอดภัย:** Mock Backend เขียนข้อมูลได้และไม่มีการป้องกันนอกจาก token ของ mock เปิดเฉพาะบนเครื่องหรือ environment สำหรับ demo
