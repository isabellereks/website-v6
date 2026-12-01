"use client";

import { money as fmt, reimbursementBreakdown, settlementMessage, type BalanceGroups, type Currency, type Ledger, type Payment } from "@/lib/trip-split/ledger";
import { blankDraft, type Draft } from "./draft";
import { Avatar } from "./ui";
import styles from "./trip-split.module.css";

type BalanceViewProps = {
  ledger: Ledger;
  groups: BalanceGroups;
  exchangeRate?: number;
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

function ReimbursementSummary({ rows, currency }: {
  rows: ReturnType<typeof reimbursementBreakdown>;
  currency: Currency;
}) {
  return (
    <section className={styles.section}>
      <h2 className={styles.sectionHeader}>How the reimbursement adds up</h2>
      <dl className={`${styles.groupBox} ${styles.reimbursementSummary}`}>
        {rows.map(({ label, amount }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{fmt(amount, currency)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export default function BalanceView({ ledger, groups, exchangeRate, onDraft, onMessage }: BalanceViewProps) {
  const people = ledger.people;
  const reimbursement = groups.length === 1 ? reimbursementBreakdown(groups[0], people) : [];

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
      await navigator.clipboard.writeText(settlementMessage(ledger, groups, exchangeRate));
      onMessage("Settlement copied");
    } catch {
      onMessage("Couldn’t copy the settlement");
    }
  }

  return groups.length ? (
    <>
      <section className={styles.section} aria-label="Send the settlement">
        <ul className={styles.group}>
          <li>
            <button type="button" className={styles.rowAction} onClick={copySettlement}>
              {groups.length === 1 ? `Copy ${groups[0].currency} Settlement` : "Copy Settlement"}
            </button>
          </li>
        </ul>
        <p className={styles.sectionFooter}>Copies what each person should send and how their share was calculated.</p>
      </section>
      {groups.map(({ currency, total, transfers, balances, shares, paid, coveredForOthers, repayments }) => (
        <div key={currency}>
          <section className={styles.section}>
            <h2 className={styles.sectionHeader}>Settle Up{groups.length > 1 ? " · " + currency : ""}</h2>
            <PaymentList transfers={transfers} people={people} currency={currency} onDraft={onDraft} />
          </section>
          {reimbursement.length > 0 && <ReimbursementSummary rows={reimbursement} currency={currency} />}
          <section className={styles.section}>
            <h2 className={styles.sectionHeader}>Shares and payments{groups.length > 1 ? " · " + currency : ""}</h2>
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
                  <span className={styles.balanceStatus}>
                    {balances[id] !== 0 ? (
                      <>
                        <span className={styles.balanceDetail}>{balances[id] > 0 ? "Gets back" : "Still owes"}</span>
                        <span className={balances[id] > 0 ? styles.positive : styles.negative}>
                          {fmt(Math.abs(balances[id]), currency)}
                        </span>
                      </>
                    ) : <span className={styles.balanceDetail}>Settled</span>}
                  </span>
                </li>
              ))}
            </ul>
            {reimbursement.length === 0 && <p className={styles.sectionFooter}>{fmt(total, currency)} spent so far.</p>}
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
