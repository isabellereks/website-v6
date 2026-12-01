export const currencies = ["MXN", "USD", "CNY", "TWD", "JPY", "KRW", "IDR"] as const;
export const currencyNames: Record<Currency, string> = {
  MXN: "Mexican Peso", USD: "US Dollar", CNY: "Chinese Yuan", TWD: "New Taiwan Dollar",
  JPY: "Japanese Yen", KRW: "South Korean Won", IDR: "Indonesian Rupiah",
};
export type Currency = typeof currencies[number];

export type BillItem = { title: string; amount: number; members: number[] };

export type Entry = {
  id: string;
  kind: "expense" | "transfer";
  title: string;
  currency: Currency;
  amount: number | null;
  payer: number;
  members: number[];
  items: BillItem[];
  day: string;
  status: "pending" | "confirmed";
  hasReceipt: boolean;
  version: number;
};

export type Ledger = {
  title: string;
  people: string[];
  entries: Entry[];
};

export const allMembers = [0, 1, 2, 3];
export const maxAmount = 100_000_000_000_000;
export const maxReceiptBytes = 650_000;

export function cents(input: string): number | null {
  const value = input.trim().replace(/[\s']/g, "");
  if (!/^\d[\d.,]*$/.test(value)) return null;
  const decimal = value.match(/[.,](\d{1,2})$/);
  const whole = decimal ? value.slice(0, decimal.index) : value;
  if (!/^\d+$|^\d{1,3}([,.]\d{3})+$/.test(whole)) return null;
  const total = Number(whole.replace(/[.,]/g, "")) * 100
    + Number((decimal?.[1] ?? "").padEnd(2, "0"));
  return Number.isInteger(total) && total > 0 && total <= maxAmount ? total : null;
}

export function detectCurrency(text: string): Currency | null {
  if (/\bNT\s*\$|\bTWD\b|新台幣|台幣/i.test(text)) return "TWD";
  if (/\bUSD\b|US\s*\$|\b(?:dollars?|d[oó]lares?)\b/i.test(text)) return "USD";
  if (/\bKRW\b|₩|원|\bwon\b/i.test(text)) return "KRW";
  if (/\bIDR\b|\bRp\.?\s*\d|\brupiah\b/i.test(text)) return "IDR";
  if (/\bJPY\b|円|\byen\b/i.test(text)) return "JPY";
  if (/\bCNY\b|\bRMB\b|元|人民币|\byuan\b/i.test(text)) return "CNY";
  if (/\bMXN\b|\bM\.?N\.?\b|\bpesos?\b/i.test(text)) return "MXN";
  return null;
}

function parseCurrency(text: string, fallback: Currency = "MXN"): Currency {
  return detectCurrency(text) ?? fallback;
}

export function parseText(input: string, people: string[]) {
  const [head, title, by, split] = input.trim().replace(/^[-*•]\s+/, "").split(/\s*\|\s*/);
  const match = head.match(/(?:\b(?:MXN|USD|CNY|RMB|TWD|JPY|KRW|IDR|Rp\.?)\s*|(?:MX|US|NT)?[$¥₩]\s*)?(\d[\d.,]*)(?:\s*(?:MXN|USD|CNY|RMB|TWD|JPY|KRW|IDR|pesos?|dollars?|d[oó]lares?|yen|won|yuan|rupiah|円|元|원)(?![a-z])(?!\s*\$))?/i);
  const before = head.match(/^([^\d]+?)\s+(?:paid(?!\s+by\b)|pag[oó])\s+/i);
  const after = head.match(/\s+(?:paid by|pag[oó])\s*:?\s*(.+)$/i)
    ?? head.match(/\s+[-–—]\s+(.+)$/);
  let label = head.slice(before?.[0].length ?? 0, after?.index ?? head.length);
  if (match) label = label.replace(match[0], " ");
  label = label.trim().replace(/^(?:for|por)\s+|^[,;: -]+|[,;: -]+$/gi, "").trim();
  const sameName = (a: string, b: string) => a.trim().localeCompare(b.trim(), undefined, { sensitivity: "accent" }) === 0;
  const who = by ?? before?.[1] ?? after?.[1] ?? "";
  const payer = people.findIndex(person => sameName(person, who));
  const selected = split?.split(",").map(name => people.findIndex(person => sameName(person, name))) ?? [];
  return {
    title: (title ?? label).slice(0, 100),
    amount: match ? cents(match[1].replace(/[,.]$/, "")) : null,
    currency: parseCurrency(head),
    payer: payer >= 0 ? payer : null,
    members: selected.length && selected.every(id => id >= 0) ? [...new Set(selected)] : allMembers,
    unknownPayer: Boolean(who && payer < 0),
    unknownMember: selected.some(id => id < 0),
  };
}

export function parseReceipt(text: string) {
  const lines = text.split("\n").map(line => line.trim()).filter(Boolean);
  const candidates: number[] = [];
  for (const [index, line] of lines.entries()) {
    if (!/\b(?:total|importe\s+a\s+pagar|amount\s+(?:due|paid)|grand\s+total)\b/i.test(line)
      || /sub\s*[-.]?\s*total|\b(?:iva|impuesto|tax|ahorro|propina|tip|descuento|art[ií]culos)\b/i.test(line)) continue;
    const fragment = line.replace(/^[^\d$]*/, "");
    const match = (fragment || lines[index + 1] || "").match(/(\d[\d.,]*)\s*(?:MXN|USD|CNY|TWD|JPY|KRW|IDR|M\.?N\.?|円|元|원)?\s*$/i);
    const amount = match && cents(match[1]);
    if (amount) candidates.push(amount);
  }
  const title = lines.find(line => /[a-záéíóúñ]{3}/i.test(line)
    && !/ticket|recibo|receipt|bienvenid|factura|copy|merchant copy/i.test(line)) ?? "";
  const distinct = new Set(candidates);
  return {
    title: title.slice(0, 100),
    amount: distinct.size === 1 ? candidates[0] : null,
    currency: detectCurrency(text),
    multipleTotals: distinct.size > 1,
  };
}

export function splitOf(amount: number, payer: number, members: number[]) {
  const base = Math.floor(amount / members.length);
  const remainder = amount % members.length;
  const order = members.includes(payer)
    ? [payer, ...members.filter(id => id !== payer)] : members;
  return order.map((id, index): [number, number] => [id, base + Number(index < remainder)]);
}

export type Payment = { from: number; to: number; amount: number };

function settlementTransfers(balances: number[]) {
  const byAmount = (a: { amount: number; id: number }, b: { amount: number; id: number }) =>
    b.amount - a.amount || a.id - b.id;
  const owed = balances.map((amount, id) => ({ id, amount })).filter(x => x.amount > 0).sort(byAmount);
  const debt = balances.map((amount, id) => ({ id, amount: -amount })).filter(x => x.amount > 0).sort(byAmount);
  const transfers: Payment[] = [];

  while (owed.length && debt.length) {
    const amount = Math.min(owed[0].amount, debt[0].amount);
    transfers.push({ from: debt[0].id, to: owed[0].id, amount });
    owed[0].amount -= amount;
    debt[0].amount -= amount;
    if (!owed[0].amount) owed.shift();
    if (!debt[0].amount) debt.shift();
  }
  return transfers;
}

export function summarize(entries: Entry[]) {
  return currencies.map(currency => {
    const paid = allMembers.map(() => 0);
    const shares = allMembers.map(() => 0);
    const coveredForOthers = allMembers.map(() => 0);
    const repayments = allMembers.map(() => 0);
    let total = 0;

    for (const entry of entries) {
      if (entry.status !== "confirmed" || entry.currency !== currency || !entry.amount) continue;
      if (entry.kind === "transfer") {
        repayments[entry.payer] += entry.amount;
        repayments[entry.members[0]] -= entry.amount;
      } else {
        total += entry.amount;
        paid[entry.payer] += entry.amount;
        const parts = entry.items.length ? entry.items : [entry];
        for (const part of parts) {
          for (const [id, share] of splitOf(part.amount!, entry.payer, part.members)) {
            shares[id] += share;
            if (id !== entry.payer) coveredForOthers[entry.payer] += share;
          }
        }
      }
    }

    const balances = paid.map((amount, id) => amount - shares[id] + repayments[id]);
    return {currency, total, paid, shares, coveredForOthers, repayments, balances, transfers: settlementTransfers(balances)};
  });
}

type BalanceGroups = ReturnType<typeof summarize>;

export function usdSettlement(groups: BalanceGroups, mxnPerUsd: number) {
  if (!Number.isFinite(mxnPerUsd) || mxnPerUsd < 0.01) return null;
  const active = groups.filter(group => group.total || group.transfers.length);
  const mxn = active.find(group => group.currency === "MXN");
  if (!mxn || active.some(group => group.currency !== "MXN" && group.currency !== "USD")) return null;
  const usd = active.find(group => group.currency === "USD");
  const converted = mxn.balances.map(amount => amount / mxnPerUsd);
  const rounded = converted.map(Math.floor);
  if (rounded.some(amount => !Number.isSafeInteger(amount))) return null;
  const remaining = -rounded.reduce((sum, amount) => sum + amount, 0);
  // Give the leftover cents to the largest fractions so the converted balances sum to zero.
  const order = [...allMembers].sort((a, b) => (converted[b] - rounded[b]) - (converted[a] - rounded[a]));
  const balances = rounded.map((amount, id) => amount + Number(order.indexOf(id) < remaining) + (usd?.balances[id] ?? 0));
  return { rate: mxnPerUsd, currency: "USD" as const, transfers: settlementTransfers(balances) };
}

export function settlementMessage({ title, people, entries }: Ledger, groups: BalanceGroups,
  settlement?: NonNullable<ReturnType<typeof usdSettlement>>) {
  const payments = new Map<string, { from: number; to: number; amounts: string[] }>();

  for (const { currency, transfers } of settlement ? [settlement] : groups) {
    for (const { from, to, amount } of transfers) {
      const key = `${from}-${to}`;
      const payment = payments.get(key) ?? { from, to, amounts: [] };
      payment.amounts.push(money(amount, currency));
      payments.set(key, payment);
    }
  }

  const rate = settlement?.rate ?? 1;
  function asUsd(getAmount: (group: BalanceGroups[number]) => number) {
    return money(Math.round(groups.reduce((sum, group) => sum +
      getAmount(group) / (group.currency === "MXN" ? rate : 1), 0)), "USD");
  }

  const total = settlement ? [asUsd(group => group.total)]
    : groups.filter(group => group.total).map(group => money(group.total, group.currency));
  const estimates = entries.filter(entry => entry.kind === "expense" && entry.status === "confirmed" && entry.amount
    && /\b(?:est(?:imate[ds]?)?|approx(?:imate)?)\b/i.test(entry.title));
  const breakdown = people.map((name, id) => {
    const shares = settlement ? [asUsd(group => group.shares[id])]
      : groups.filter(group => group.shares[id]).map(group => money(group.shares[id], group.currency));
    const paid = settlement ? [asUsd(group => group.paid[id])]
      : groups.filter(group => group.paid[id]).map(group => money(group.paid[id], group.currency));
    const covered = settlement && groups.some(group => group.coveredForOthers[id])
      ? [`Covered for others ${asUsd(group => group.coveredForOthers[id])}`] : [];
    return [
      name,
      `Share ${shares.join(" + ") || "0"}`,
      `Paid toward bills ${paid.join(" + ") || "0"}`,
      ...covered,
      ...groups.filter(group => group.repayments[id]).map(group => {
        const direction = group.repayments[id] > 0 ? "sent" : "received";
        return `Reimbursements ${money(Math.abs(group.repayments[id]), group.currency)} ${direction}`;
      }),
    ].join(" · ");
  });

  return [
    `${title} · Expense split`,
    "",
    payments.size ? "What to send" : "Everyone’s settled up.",
    ...[...payments.values()].sort((a, b) => a.from - b.from || a.to - b.to)
      .map(({ from, to, amounts }) => `${people[from]} pays ${people[to]} · ${amounts.join(" + ")}`),
    ...(settlement ? [`USD estimate at MXN ${settlement.rate} per US$1.`] : []),
    ...(total.length ? ["", `Group spending · ${total.join(" + ")}`] : []),
    "",
    "Shares and amounts already paid",
    ...breakdown,
    ...(estimates.length ? ["", "Estimates included", ...estimates.map(entry =>
      `${entry.title} · ${money(entry.amount!, entry.currency)}`)] : []),
  ].join("\n");
}

const moneyFormats = new Map(currencies.map(currency => [
  currency,
  new Intl.NumberFormat("en-US", {
    style: "currency", currency, currencyDisplay: "code",
    minimumFractionDigits: 2, maximumFractionDigits: 2,
  }),
]));

const cancunDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Cancun", year: "numeric", month: "2-digit", day: "2-digit",
});

export function money(amount: number, currency: Currency) {
  return moneyFormats.get(currency)!.format(amount / 100);
}

export function tripDay() {
  return cancunDate.format(new Date());
}
