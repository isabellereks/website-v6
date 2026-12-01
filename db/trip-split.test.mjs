import test from "node:test";
import assert from "node:assert/strict";
import { cents, parseReceipt, parseText, reimbursementBreakdown, settlementInCurrency, settlementMessage, summarize } from "../src/lib/trip-split/ledger.ts";

const people = ["Alex", "Casey", "Jordan", "Morgan"];
const base = {
  id: "expense", kind: "expense", title: "Dinner", amount: 10001, currency: "MXN",
  payer: 0, members: [0, 1, 2, 3], items: [], day: "2026-11-29", status: "confirmed", hasReceipt: false, version: 1,
};

test("amounts support common thousands and decimal separators", () => {
  assert.equal(cents("1,234.50"), 123450);
  assert.equal(cents("1.234,50"), 123450);
  assert.equal(cents("480"), 48000);
  assert.equal(cents("1.2.3"), null);
  assert.equal(cents("-30"), null);
});

test("group text recognizes payer, currency and optional named split", () => {
  const first = parseText("Alex paid 480 MXN for the taxi", people);
  assert.deepEqual([first.payer, first.amount, first.title, first.currency], [0, 48000, "the taxi", "MXN"]);
  const second = parseText("19.40 USD | Drinks | casey | Alex, Morgan", people);
  assert.deepEqual([second.payer, second.amount, second.title, second.currency, second.members],
    [1, 1940, "Drinks", "USD", [0, 3]]);
  assert.equal(parseText("Sam paid 1 for water", people).unknownPayer, true);
  const trailing = parseText("480 MXN for the taxi paid by Alex", people);
  assert.deepEqual([trailing.payer, trailing.title], [0, "the taxi"]);
});

test("receipt OCR ignores subtotal, and defers conflicting totals", () => {
  assert.equal(parseReceipt("LA TAQUERIA\nSUBTOTAL 900.00\nTOTAL $1,045.00").amount, 104500);
  assert.equal(parseReceipt("LA TAQUERIA\nTOTAL MXN 450.00\nTOTAL 500.00").amount, null);
});

test("split cents sum exactly, including when shares are itemized", () => {
  const group = summarize([base])[0];
  assert.deepEqual(group.balances, [7500, -2500, -2500, -2500]);
  const dinner = { ...base, items: [
    { title: "Guacamole", amount: 6001, members: [0, 1, 2] },
    { title: "Tacos", amount: 4000, members: [3] },
  ]};
  const result = summarize([dinner])[0];
  assert.equal(result.total, 10001);
  assert.deepEqual(result.balances, [8000, -2000, -2000, -4000]);
  assert.deepEqual(result.transfers, [
    { from: 3, to: 0, amount: 4000 }, { from: 1, to: 0, amount: 2000 }, { from: 2, to: 0, amount: 2000 },
  ]);
});

test("pending receipts and transfers don't inflate spending and currencies don't mix", () => {
  const result = summarize([
    base, { ...base, status: "pending" }, { ...base, currency: "USD" },
    { ...base, kind: "transfer", amount: 2500, payer: 1, members: [0] },
  ]);
  assert.equal(result[0].total, 10001);
  assert.deepEqual(result[0].paid, [10001, 0, 0, 0]);
  assert.deepEqual(result[0].shares, [2501, 2500, 2500, 2500]);
  assert.deepEqual(result[0].repayments, [-2500, 2500, 0, 0]);
  assert.deepEqual(result[0].balances, [5000, 0, -2500, -2500]);
  assert.deepEqual(result[1].balances, [7500, -2500, -2500, -2500]);
});

test("settlement text combines currencies per transfer and calls out estimated expenses", () => {
  const entries = [base, { ...base, currency: "USD", title: "Ride (estimated total)" }];
  const message = settlementMessage({ title: "Trip", people, entries }, summarize(entries)).replace(/\s(?=\d)/g, " ");
  assert.match(message, /Casey pays Alex · MXN 25\.00 \+ USD 25\.00/);
  assert.match(message, /Alex · Share MXN 25\.01 \+ USD 25\.01 · Paid toward bills MXN 100\.01 \+ USD 100\.01/);
  assert.match(message, /Estimates included\nRide \(estimated total\) · USD 100\.01/);
});

test("the display currency combines expenses and clears after reimbursements", () => {
  const rate = 18.307725;
  const entries = [base, { ...base, id: "ride", amount: 650, currency: "USD", payer: 1 }];
  const groups = summarize(entries);
  for (const [currency, total] of [["USD", 1196], ["MXN", 21901]]) {
    const settlement = settlementInCurrency(groups, currency, rate);
    assert.equal(settlement.currency, currency);
    assert.equal(settlement.total, total);
    assert.equal(settlement.shares.reduce((sum, share) => sum + share, 0), total);
    assert.ok(settlement.transfers.length > 0);
    const message = settlementMessage({ title: "Trip", people, entries }, [settlement], rate);
    assert.match(message, /Exchange rate used · MXN 18\.307725 per US\$1/);
    assert.match(message, new RegExp(`pays Alex · ${currency}`));
    if (currency === "USD") assert.match(message, /Covered for others USD\s4\.10/);
    const payments = settlement.transfers.map(({ from, to, amount }, id) => ({
      ...base, id: `payment-${id}`, kind: "transfer", currency, payer: from, members: [to], amount,
    }));
    assert.deepEqual(settlementInCurrency(summarize([...entries, ...payments]), currency, rate).transfers, []);
  }
  assert.equal(settlementInCurrency(groups, "USD", 0), null);
  assert.equal(settlementInCurrency(summarize([...entries, { ...base, currency: "TWD" }]), "USD", rate), null);
});


test("the payment explanation reconciles group spending to a sole reimbursement", () => {
  const entries = [base, {
    ...base, amount: 4000, payer: 1, items: [{ title: "Solo lunch", amount: 4000, members: [1] }],
  }];
  const [group] = summarize(entries);
  const rows = reimbursementBreakdown(group, people);
  assert.deepEqual(rows.map(row => row.amount), [14001, 4000, 2501, 7500]);
  assert.match(settlementMessage({ title: "Trip", people, entries }, [group]), /Alex’s total reimbursement · MXN\s75\.00/);

  const caseyPayment = { ...base, kind: "transfer", amount: 2500, payer: 1, members: [0] };
  const [partlyReimbursed] = summarize([...entries, caseyPayment]);
  assert.deepEqual(reimbursementBreakdown(partlyReimbursed, people), rows);
  assert.equal(partlyReimbursed.balances[0], 5000);
});
