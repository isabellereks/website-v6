"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ChangeEvent, type FormEvent } from "react";
import { parseText, summarize, tripDay, type Entry, type Ledger } from "@/lib/trip-split/ledger";
import EntryEditor from "./entry-editor";
import { blankDraft, type Draft } from "./draft";
import { preparePhoto } from "./receipt";
import TripAccess from "./trip-access";
import { api, getInvite, readError, subscribeInvite } from "./client";
import { Avatar, Icon } from "./ui";
import { money as fmt } from "@/lib/trip-split/ledger";
import styles from "./trip-split.module.css";

const emptyInvite = () => "";

function dayLabel(day: string) {
  const today = tripDay();
  const yesterday = new Date(today + "T00:00:00Z");
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  if (day === today) return "Today";
  if (day === yesterday.toISOString().slice(0, 10)) return "Yesterday";
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long", month: "short", day: "numeric", timeZone: "UTC",
  }).format(new Date(day + "T00:00:00Z"));
}

function listNames(names: string[]) {
  return names.length < 2 ? names.join("") : names.slice(0, -1).join(", ") + " & " + names.at(-1);
}

function byDay(entries: Entry[]) {
  const days = new Map<string, Entry[]>();
  for (const entry of entries) days.set(entry.day, [...(days.get(entry.day) ?? []), entry]);
  return [...days];
}

function TripLedger({ token }: { token: string }) {
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [issue, setIssue] = useState("");
  const [toast, setToast] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [view, setView] = useState<"expenses" | "balances">("expenses");
  const cameraInput = useRef<HTMLInputElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const batch = useRef<string[]>([]);
  const [pasting, setPasting] = useState(false);
  const activeRequest = useRef(0);
  const toastTimer = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++activeRequest.current;
    try {
      const response = await api("", token);
      const ledger: Ledger = await response.json();
      if (request === activeRequest.current) {
        setLedger(ledger);
        setIssue("");
      }
    } catch (error) {
      if (request === activeRequest.current) setIssue(readError(error));
    }
  }, [token]);

  useEffect(() => {
    const initial = window.setTimeout(() => void refresh(), 0);
    const interval = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 15_000);
    const wake = () => { if (!document.hidden) void refresh(); };
    document.addEventListener("visibilitychange", wake);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [refresh]);

  function flash(message: string) {
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 1800);
  }

  async function photoChosen(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setPreparing(true);
    try {
      setDraft(blankDraft({ photo: await preparePhoto(file) }));
    } catch (error) {
      flash(readError(error));
    } finally {
      setPreparing(false);
    }
  }

  function reviewText(line: string, people: string[]) {
    const parsed = parseText(line, people);
    setDraft(blankDraft({
      ...parsed,
      note: parsed.unknownMember ? "Check who shares this expense." : undefined,
    }));
  }

  function submitText(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const lines = String(data.get("expenses") ?? "").split("\n").map(line => line.trim()).filter(Boolean);
    if (!lines.length || !ledger) return;
    if (lines.length > 30) {
      flash("Review up to 30 expenses at once.");
      return;
    }
    batch.current = lines.slice(1);
    setPasting(false);
    reviewText(lines[0], ledger.people);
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

  async function shareText(data: ShareData, fallback: string) {
    try {
      if (navigator.share) {
        await navigator.share(data);
        return;
      }
      await navigator.clipboard.writeText(fallback);
      flash("Copied");
    } catch {
      /* Share sheet dismissed. */
    }
  }

  if (!ledger) {
    if (issue) return <TripAccess problem={issue} />;
    return <div className={styles.loading} role="status"><span className={styles.spinner} /></div>;
  }

  const balance = summarize(ledger.entries).filter(group => group.total || group.transfers.length);
  const people = ledger.people;

  function shareBalances() {
    const lines = balance.flatMap(({ currency, transfers }) =>
      transfers.map(({ from, to, amount }) => people[from] + " → " + people[to] + "  " + fmt(amount, currency)));
    const text = [ledger!.title, ...(lines.length ? lines : ["Everyone’s settled up."])].join("\n");
    void shareText({ text }, text);
  }

  return (
    <div className={styles.shell}>
      <div className={styles.navBar}>
        <button type="button" className={styles.navIcon} aria-label="Share trip link"
          onClick={() => void shareText({ title: ledger.title, url: location.href }, location.href)}>
          <Icon name="share" />
        </button>
      </div>
      <h1 className={styles.largeTitle}>{ledger.title}</h1>
      <p className={styles.subtitle}>{listNames(people)}</p>

      <div className={styles.segment} role="tablist">
        <button role="tab" aria-selected={view === "expenses"} onClick={() => setView("expenses")}>Expenses</button>
        <button role="tab" aria-selected={view === "balances"} onClick={() => setView("balances")}>Balances</button>
      </div>

      {issue && <p className={styles.banner} role="alert">{issue}</p>}
      {pasting && (
        <form onSubmit={submitText} className={styles.quickEntry}>
          <label htmlFor="quick-expenses">Paste expenses</label>
          <textarea id="quick-expenses" name="expenses" rows={3} maxLength={6000} required
            placeholder={people[0] + " paid 480 MXN for the taxi"} />
          <p>One expense per line.</p>
          <button type="submit" className={styles.capsule}>Review text</button>
        </form>
      )}

      {view === "expenses" ? (
        ledger.entries.length ? byDay(ledger.entries).map(([day, entries]) => (
          <section key={day} className={styles.section}>
            <h2 className={styles.sectionHeader}>{dayLabel(day)}</h2>
            <ul className={styles.group}>
              {entries.map(entry => {
                const transfer = entry.kind === "transfer";
                const pending = entry.status === "pending";
                const shared = entry.items.length ? entry.items.length + " items"
                  : entry.members.length === people.length ? "split with everyone"
                  : "split with " + listNames(entry.members.map(id => people[id]));
                return (
                  <li key={entry.id}>
                    <button type="button" className={styles.row} onClick={() => setDraft({ ...entry })}>
                      <Avatar name={people[entry.payer]} index={entry.payer} size={38} />
                      <span className={styles.rowText}>
                        <span className={styles.rowTitle}>
                          {transfer ? people[entry.payer] + " paid " + people[entry.members[0]] : entry.title}
                        </span>
                        <span className={pending ? styles.rowPending : styles.rowDetail}>
                          {pending ? "Needs a total" : transfer ? "Payment" : people[entry.payer] + " paid · " + shared}
                        </span>
                      </span>
                      <span className={styles.rowValue}>
                        {entry.amount !== null && fmt(entry.amount, entry.currency)}
                      </span>
                      <span className={styles.chevron}><Icon name="chevron" size={13} /></span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )) : (
          <div className={styles.empty}>
            <span className={styles.emptyIcon}><Icon name="camera" size={48} /></span>
            <h2>No Expenses</h2>
            <p>Snap a receipt or tap New Expense.</p>
          </div>
        )
      ) : balance.length ? (
        <>
          {balance.map(({ currency, total, transfers, balances }) => (
            <div key={currency}>
              <section className={styles.section}>
                <h2 className={styles.sectionHeader}>Settle Up{balance.length > 1 ? " · " + currency : ""}</h2>
                <ul className={styles.group}>
                  {transfers.length ? transfers.map(({ from, to, amount }) => (
                    <li key={from + "-" + to} className={styles.row}>
                      <Avatar name={people[from]} index={from} size={38} />
                      <span className={styles.rowText}>
                        <span className={styles.rowTitle}>{people[from]} → {people[to]}</span>
                        <span className={styles.rowDetail}>{fmt(amount, currency)}</span>
                      </span>
                      <button type="button" className={styles.capsule} onClick={() =>
                        setDraft(blankDraft({ kind: "transfer", currency, amount, payer: from, members: [to] }))}>
                        Mark Paid
                      </button>
                    </li>
                  )) : (
                    <li className={styles.row}><span className={styles.rowTitle}>Everyone’s settled up.</span></li>
                  )}
                </ul>
              </section>
              <section className={styles.section}>
                <h2 className={styles.sectionHeader}>Everyone{balance.length > 1 ? " · " + currency : ""}</h2>
                <ul className={styles.group}>
                  {people.map((name, id) => (
                    <li key={name} className={styles.row}>
                      <Avatar name={name} index={id} size={38} />
                      <span className={styles.rowText}><span className={styles.rowTitle}>{name}</span></span>
                      <span className={balances[id] > 0 ? styles.positive : balances[id] < 0 ? styles.negative : styles.rowDetail}>
                        {balances[id] > 0 ? "+" : balances[id] < 0 ? "−" : ""}
                        {balances[id] ? fmt(Math.abs(balances[id]), currency) : "Even"}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className={styles.sectionFooter}>{fmt(total, currency)} spent so far.</p>
              </section>
            </div>
          ))}
          <section className={styles.section}>
            <ul className={styles.group}>
              <li><button type="button" className={styles.rowAction} onClick={shareBalances}>Share Balances</button></li>
              <li><button type="button" className={styles.rowAction} onClick={exportLedger}>Export ledger</button></li>
            </ul>
          </section>
        </>
      ) : (
        <div className={styles.empty}>
          <h2>All Even</h2>
          <p>Balances appear after the first expense.</p>
        </div>
      )}

      <input type="file" accept="image/*" capture="environment" hidden ref={cameraInput} onChange={photoChosen} />
      <input type="file" accept="image/*" hidden ref={photoInput} onChange={photoChosen} />
      <nav className={styles.toolbar} aria-label="Add">
        <button type="button" className={styles.toolbarNew} onClick={() => setDraft(blankDraft())}>
          <Icon name="plus" size={24} /> New Expense
        </button>
        <div className={styles.addTools}>
          <button type="button" className={styles.navIcon} aria-label="Paste expense text" aria-expanded={pasting}
            onClick={() => setPasting(value => !value)}>Aa</button>
          <button type="button" className={styles.navIcon} disabled={preparing}
            onClick={() => photoInput.current?.click()} aria-label="Choose receipt photo"><Icon name="photo" /></button>
          <button type="button" className={styles.navIcon} disabled={preparing}
            onClick={() => cameraInput.current?.click()} aria-label="Scan receipt">
            {preparing ? <span className={styles.spinner} /> : <Icon name="camera" size={27} />}
          </button>
        </div>
      </nav>

      <div className={styles.toast} data-show={Boolean(toast)} role="status">{toast}</div>

      {draft && (
        <EntryEditor key={draft.id} draft={draft} people={people} token={token}
          onClose={() => { batch.current = []; setDraft(null); }}
          onSaved={message => {
            const next = batch.current.shift();
            if (next) reviewText(next, people);
            else setDraft(null);
            flash(message);
            void refresh();
          }} />
      )}
    </div>
  );
}

export default function TripSplit() {
  const token = useSyncExternalStore(subscribeInvite, getInvite, emptyInvite);
  return (
    <main className={styles.page}>
      {token ? <TripLedger key={token} token={token} /> : <TripAccess />}
    </main>
  );
}
