import { allMembers, currencies, tripDay, type BillItem, type Currency, type Entry } from "@/lib/trip-split/ledger";

export type Draft = {
  id: string;
  kind: Entry["kind"];
  title: string;
  amount: number | null;
  payer: number | null;
  members: number[];
  currency: Currency;
  day: string;
  version?: number;
  hasReceipt?: boolean;
  photo?: Blob;
  items?: BillItem[];
  note?: string;
};

export const currencyKey = "trip-split-currency";

function lastCurrency(): Currency {
  try {
    const saved = localStorage.getItem(currencyKey);
    return currencies.includes(saved as Currency) ? saved as Currency : "MXN";
  } catch {
    return "MXN";
  }
}

export function blankDraft(initial: Partial<Draft> = {}): Draft {
  return {
    id: crypto.randomUUID(), kind: "expense", title: "", amount: null, payer: null,
    members: allMembers, currency: lastCurrency(), day: tripDay(), ...initial,
  };
}
