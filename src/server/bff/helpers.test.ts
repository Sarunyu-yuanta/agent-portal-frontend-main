// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { settle } from "./aggregate";
import { riskBucket } from "./clients";
import { toNumber, toThb } from "./money";

vi.mock("@/lib/report-error", () => ({ reportError: vi.fn() }));

describe("money", () => {
  it("converts decimal strings to display numbers", () => {
    expect(toThb({ amount: "450000000.00", currency: "THB" })).toBe(450000000);
    expect(toThb({ amount: "-5580000.5", currency: "THB" })).toBe(-5580000.5);
    expect(toNumber({ amount: "40000.1234", currency: "USD" })).toBe(40000.12);
  });

  it("refuses a non-THB amount where THB is expected", () => {
    expect(() => toThb({ amount: "1.00", currency: "USD" })).toThrow(/THB/);
  });
});

describe("settle", () => {
  it("keeps the parts that worked and names the ones that failed", async () => {
    const { values, unavailable } = await settle({
      summary: Promise.resolve(1),
      topHoldings: Promise.reject(new Error("down")),
      activity: Promise.resolve(["a"]),
    });
    expect(values).toEqual({ summary: 1, topHoldings: undefined, activity: ["a"] });
    expect(unavailable).toEqual(["topHoldings"]);
  });
});

describe("riskBucket (provisional, Q-CL-02)", () => {
  it("maps the contract example level 4 to AGGRESSIVE", () => {
    expect(riskBucket(1)).toBe("CONSERVATIVE");
    expect(riskBucket(2)).toBe("CONSERVATIVE");
    expect(riskBucket(3)).toBe("MODERATE");
    expect(riskBucket(4)).toBe("AGGRESSIVE");
    expect(riskBucket(8)).toBe("AGGRESSIVE");
  });
});
