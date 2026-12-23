import { resetMockBackend } from "@/server/be/mock/gateway";

export const dynamic = "force-dynamic";

/** Puts the mock backend's data back to the seed. 404 unless `MOCK_BE_ENABLED=true`. */
export function POST() {
  return resetMockBackend();
}
