/**
 * Name and sector per underlying ticker — what the FCN presentation prints
 * beside each logo. Mock content: the backend sends these on the product
 * (`Underlying.name` / `sector`), and the mock backend reads them from here.
 */
export const TICKER_INFO: Record<string, { name: string; sector: string }> = {
  KO: { name: "The Coca-Cola Company", sector: "Consumer Staples" },
  WMT: { name: "Walmart Inc.", sector: "Consumer Staples" },
  AAPL: { name: "Apple Inc.", sector: "Information Technology" },
  AMZN: { name: "Amazon.com Inc.", sector: "Consumer Discretionary" },
  NFLX: { name: "Netflix Inc.", sector: "Communication Services" },
  MSFT: { name: "Microsoft Corp.", sector: "Information Technology" },
  META: { name: "Meta Platforms Inc.", sector: "Communication Services" },
  NVDA: { name: "NVIDIA Corp.", sector: "Information Technology" },
  GOOGL: { name: "Alphabet Inc.", sector: "Communication Services" },
  TSLA: { name: "Tesla Inc.", sector: "Consumer Discretionary" },
  JPM: { name: "JPMorgan Chase & Co.", sector: "Financials" },
  BAC: { name: "Bank of America Corp.", sector: "Financials" },
  V: { name: "Visa Inc.", sector: "Financials" },
  JNJ: { name: "Johnson & Johnson", sector: "Health Care" },
  PFE: { name: "Pfizer Inc.", sector: "Health Care" },
  BABA: { name: "Alibaba Group", sector: "Consumer Discretionary" },
  TSM: { name: "Taiwan Semiconductor", sector: "Information Technology" },
  INTC: { name: "Intel Corp.", sector: "Information Technology" },
  AMD: { name: "Advanced Micro Devices", sector: "Information Technology" },
  DIS: { name: "The Walt Disney Company", sector: "Communication Services" },
};
