"use client";

import { useState } from "react";
import { money as fmt, settlementMessage, summarize, usdSettlement, type Currency, type Ledger, type Payment } from "@/lib/trip-split/ledger";
import { blankDraft, type Draft } from "./draft";
import { Avatar } from "./ui";
import styles from "./trip-split.module.css";

type BalanceViewProps = {
  ledger: Ledger;
  onDraft: (draft: Draft) => void;
  onMessage: (text: string) => void;
};

function PaymentList({ transfers, people, currency, onDraft }: {
  transfers: Payment[];
  people: string[];
  currency: Currency;
  onDraft: BalanceViewProps["onDraft"];
}) {
  return (
    <ul className={styles.group}>
      {transfers.length ? transfers.map(({ from, to, amount }) => (
        <li key={`${from}-${to}`} className={styles.row}>
          <Avatar name={people[from]} index={from} size={38} />
          <span className={styles.rowText}>
            <span className={styles.rowTitle}>{people[from]} → {people[to]}</span>
            <span className={styles.rowDetail}>{fmt(amount, currency)}</span>
          </span>
          <button type="button" className={styles.capsule} onClick={() =>
            onDraft(blankDraft({ kind: "transfer", currency, amount, payer: from, members: [to] }))}>
            Mark Paid
          </button>
        </li>
      )) : (
        <li className={styles.row}><span className={styles.rowTitle}>Everyone’s settled up.</span></li>
      )}
    </ul>
  );
}

export default function BalanceView({ ledger, onDraft, onMessage }: BalanceViewProps) {
  const [rateInput, setRateInput] = useState(() => typeof window === "undefined" ? ""
    : new URLSearchParams(window.location.search).get("mxnPerUsd") ?? "");
  const balance = summarize(ledger.entries).filter(group => group.total || group.transfers.length);
  const supportsUsd = balance.some(group => group.currency === "MXN")
    && balance.every(group => group.currency === "MXN" || group.currency === "USD");
  const inUsd = usdSettlement(balance, Number(rateInput));
  const people = ledger.people;

  function updateRate(value: string) {
    setRateInput(value);
    const url = new URL(window.location.href);
    if (value) url.searchParams.set("mxnPerUsd", value);
    else url.searchParams.delete("mxnPerUsd");
    window.history.replaceState(window.history.state, "", url);
  }

  function exportLedger() {
    const data = new Blob([JSON.stringify(ledger, null, 2)], {type: "application/json"});
    const url = URL.createObjectURL(data);
    const link = document.createElement("a");
    link.href = url;
    link.download = "trip-split-ledger.json";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function copySettlement() {
    try {
      await navigator.clipboard.writeText(settlementMessage(ledger, balance, inUsd ?? undefined));
      onMessage("Settlement copied");
    } catch {
      onMessage("Couldn’t copy the settlement");
    }
  }

  return balance.length ? (
    <>
      <section className={styles.section} aria-label="Send the settlement">
        {supportsUsd && (
          <div className={styles.settlementRate}>
            <label htmlFor="settlement-rate">MXN per US$1</label>
            <input id="settlement-rate" type="number" inputMode="decimal" min="0.01" step="any"
              value={rateInput} onChange={event => updateRate(event.currentTarget.value)}
              placeholder="Enter rate" aria-describedby="settlement-rate-help" />
          </div>
        )}
        <ul className={styles.group}>
          <li><button type="button" className={styles.rowAction} onClick={copySettlement}>{inUsd ? "Copy USD Settlement" : "Copy Settlement"}</button></li>
        </ul>
        <p id="settlement-rate-help" className={styles.sectionFooter}>
          {supportsUsd && !inUsd ? "Enter an exchange rate to settle in US dollars."
            : "Copies what each person should send and how their share was calculated."}
        </p>
      </section>
      {inUsd && (
        <section className={styles.section}>
          <h2 className={styles.sectionHeader}>Settle Up · USD estimate</h2>
          <PaymentList transfers={inUsd.transfers} people={people} currency="USD" onDraft={onDraft} />
        </section>
      )}
      {balance.map(({ currency, total, transfers, balances, shares, paid, coveredForOthers, repayments }) => (
        <div key={currency}>
          {!inUsd && (
            <section className={styles.section}>
              <h2 className={styles.sectionHeader}>Settle Up{balance.length > 1 ? " · " + currency : ""}</h2>
              <PaymentList transfers={transfers} people={people} currency={currency} onDraft={onDraft} />
            </section>
          )}
          <section className={styles.section}>
            <h2 className={styles.sectionHeader}>Shares and payments{balance.length > 1 ? " · " + currency : ""}</h2>
            <ul className={styles.group}>
              {people.map((name, id) => (
                <li key={name} className={styles.row}>
                  <Avatar name={name} index={id} size={38} />
                  <span className={styles.rowText}>
                    <span className={styles.rowTitle}>{name}</span>
                    <span className={styles.balanceDetail}>Share {fmt(shares[id], currency)}</span>
                    <span className={styles.balanceDetail}>Paid toward bills {fmt(paid[id], currency)}</span>
                    {coveredForOthers[id] > 0 && <span className={styles.balanceDetail}>Covered for others {fmt(coveredForOthers[id], currency)}</span>}
                    {repayments[id] !== 0 && (
                      <span className={styles.balanceDetail}>
                        Reimbursements {repayments[id] > 0 ? "sent" : "received"} {fmt(Math.abs(repayments[id]), currency)}
                      </span>
                    )}
                  </span>
                  {!inUsd && <span className={styles.balanceStatus}>
                    {balances[id] !== 0 ? (
                      <>
                        <span className={styles.balanceDetail}>{balances[id] > 0 ? "Gets back" : "Still owes"}</span>
                        <span className={balances[id] > 0 ? styles.positive : styles.negative}>
                          {fmt(Math.abs(balances[id]), currency)}
                        </span>
                      </>
                    ) : <span className={styles.balanceDetail}>Settled</span>}
                  </span>}
                </li>
              ))}
            </ul>
            <p className={styles.sectionFooter}>{fmt(total, currency)} spent so far.</p>
          </section>
        </div>
      ))}
      <section className={styles.section}>
        <ul className={styles.group}>
          <li><button type="button" className={styles.rowAction} onClick={exportLedger}>Export ledger</button></li>
        </ul>
      </section>
    </>
  ) : (
    <div className={styles.empty}>
      <h2>All Even</h2>
      <p>Balances appear after the first expense.</p>
    </div>
  );
}
