"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  allMembers, cents, currencies, currencyNames, money as fmt, splitOf,
  type BillItem, type Currency,
} from "@/lib/trip-split/ledger";
import { api, readError } from "./client";
import { photoData, readReceipt } from "./receipt";
import { Avatar, Icon, People } from "./ui";
import { currencyKey, type Draft } from "./draft";
import styles from "./trip-split.module.css";

type Props = {
  draft: Draft;
  people: string[];
  token: string;
  onClose: () => void;
  onSaved: (message: string) => void;
};

type ItemDraft = { id: string; title: string; amount: string; members: number[] };

const toggle = (list: number[], id: number) =>
  list.includes(id) ? list.filter(x => x !== id) : [...list, id].sort();

export default function EntryEditor({ draft, people, token, onClose, onSaved }: Props) {
  const transfer = draft.kind === "transfer";
  const capture = Boolean(draft.photo && !draft.version);
  const [title, setTitle] = useState(draft.title === "Receipt" ? "" : draft.title);
  const [amount, setAmount] = useState(draft.amount ? (draft.amount / 100).toFixed(2) : "");
  const [currency, setCurrency] = useState(draft.currency);
  const [payer, setPayer] = useState<number | null>(draft.payer);
  const [members, setMembers] = useState(draft.members);
  const [items, setItems] = useState<ItemDraft[]>(() => draft.items?.map((item, index) => ({
    id: String(index), title: item.title, amount: (item.amount / 100).toFixed(2), members: item.members,
  })) ?? []);
  const [itemized, setItemized] = useState(items.length > 0);
  const [day, setDay] = useState(draft.day);
  const [receiptUrl, setReceiptUrl] = useState("");
  const [photo, setPhoto] = useState(draft.photo);
  const [scanning, setScanning] = useState(capture);
  const [scanStatus, setScanStatus] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [closing, setClosing] = useState(false);
  const scanned = useRef(false);

  const total = cents(amount);
  const hasPhoto = Boolean(draft.photo || draft.hasReceipt);
  const itemTotal = items.reduce((sum, item) => sum + (cents(item.amount) ?? 0), 0);
  const remainder = total === null ? null : total - itemTotal;

  function dismiss(after = onClose) {
    setClosing(true);
    window.setTimeout(after, 220);
  }

  useEffect(() => {
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  useEffect(() => {
    if (!photo && !draft.hasReceipt) return;
    let active = true;
    let url = "";
    async function getPhoto() {
      try {
        const data = photo ?? await (await api("?receipt=" + draft.id, token)).blob();
        if (active) {
          url = URL.createObjectURL(data);
          setReceiptUrl(url);
          if (!photo) setPhoto(data);
        }
      } catch (error) {
        if (active) setScanStatus(readError(error));
      }
    }
    void getPhoto();
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [draft.hasReceipt, draft.id, photo, token]);

  async function scan(image: Blob) {
    setScanning(true);
    setScanStatus("");
    try {
      const result = await readReceipt(image);
      if (result.amount) {
        setAmount(value => value || (result.amount! / 100).toFixed(2));
        if (result.currency) setCurrency(result.currency);
      }
      if (result.title) setTitle(value => value || result.title);
      setScanStatus(result.amount ? "Total found — double-check it."
        : "Couldn’t find a total. Type it in, or save and add it later.");
    } catch {
      setScanStatus("Couldn’t read the photo. Type the total in.");
    } finally {
      setScanning(false);
    }
  }

  // A fresh photo is read straight away, like the camera in Notes.
  useEffect(() => {
    if (!capture || scanned.current || !draft.photo) return;
    scanned.current = true;
    void scan(draft.photo);
  }, [capture, draft.photo]);

  function addItem(title = "", value = "", who = allMembers) {
    setItems(rows => [...rows, { id: crypto.randomUUID(), title, amount: value, members: who }]);
  }

  function editItem(id: string, changes: Partial<ItemDraft>) {
    setItems(rows => rows.map(row => row.id === id ? { ...row, ...changes } : row));
  }

  // What still blocks saving, in plain words. Empty means ready.
  let missing = "";
  if (payer === null) missing = transfer ? "Choose who paid." : "Choose who paid.";
  else if (transfer && (members[0] === undefined || members[0] === payer)) missing = "Choose who got paid.";
  else if (total === null && (transfer || !hasPhoto || amount.trim())) missing = "Enter an amount.";
  else if (total !== null && !transfer && itemized) {
    if (!items.length) missing = "Add an item.";
    else if (items.some(item => !item.title.trim() || !cents(item.amount))) missing = "Give every item a name and price.";
    else if (items.some(item => !item.members.length)) missing = "Pick who had each item.";
    else if (remainder! > 0) missing = fmt(remainder!, currency) + " left to assign.";
    else if (remainder! < 0) missing = "Items are " + fmt(-remainder!, currency) + " over the total.";
  } else if (!transfer && !members.length) missing = "Choose who’s splitting.";
  const pending = !transfer && total === null;

  async function save(event?: FormEvent) {
    event?.preventDefault();
    if (missing || saving) return;
    setError("");
    const parts: BillItem[] = itemized && !pending
      ? items.map(item => ({ title: item.title.trim(), amount: cents(item.amount)!, members: item.members }))
      : [];
    setSaving(true);
    try {
      await api("", token, {
        action: "save", id: draft.id, version: draft.version, kind: draft.kind,
        title: transfer ? "Payment" : title.trim() || (hasPhoto ? "Receipt" : "Expense"),
        amount: total, currency, payer, day,
        members: parts.length ? [...new Set(parts.flatMap(item => item.members))].sort() : members,
        items: parts,
        status: pending ? "pending" : "confirmed",
        receipt: draft.photo ? await photoData(draft.photo) : undefined,
      });
      try { localStorage.setItem(currencyKey, currency); } catch { /* Private mode. */ }
      const message = pending ? "Saved for Later" : transfer ? "Payment Recorded" : draft.version ? "Updated" : "Added";
      dismiss(() => onSaved(message));
    } catch (error) {
      setError(readError(error));
      setSaving(false);
    }
  }

  async function remove() {
    setSaving(true);
    setError("");
    try {
      await api("", token, { action: "delete", id: draft.id, version: draft.version });
      dismiss(() => onSaved("Deleted"));
    } catch (error) {
      setError(readError(error));
      setSaving(false);
    }
  }

  const costs = new Map<number, number>();
  if (!transfer && total) {
    const parts = itemized
      ? items.map(item => ({ amount: cents(item.amount) ?? 0, members: item.members }))
      : [{ amount: total, members }];
    for (const part of parts) {
      if (!part.amount || !part.members.length) continue;
      for (const [id, share] of splitOf(part.amount, payer ?? -1, part.members)) {
        costs.set(id, (costs.get(id) ?? 0) + share);
      }
    }
  }

  const heading = transfer ? "Payment" : draft.version ? "Expense" : capture ? "Receipt" : "New Expense";

  return (
    <div className={styles.sheetLayer} data-closing={closing}>
      <div className={styles.backdrop} onClick={() => dismiss()} />
      <section className={styles.sheet} role="dialog" aria-modal="true" aria-labelledby="sheet-title">
        <header className={styles.sheetBar}>
          <button type="button" className={styles.barButton} onClick={() => dismiss()}>Cancel</button>
          <h2 id="sheet-title">{heading}</h2>
          <button type="button" className={styles.barButton} data-strong
            disabled={Boolean(missing) || saving || scanning} onClick={() => void save()}>
            {saving ? <span className={styles.spinner} /> : draft.version ? "Done" : pending ? "Save" : "Add"}
          </button>
        </header>

        <form className={styles.sheetBody} onSubmit={save}>
          {draft.note && <p className={styles.sectionFooter}>{draft.note}</p>}
          {receiptUrl && (
            <a className={styles.receipt} href={receiptUrl} target="_blank" rel="noreferrer" aria-label="Open receipt photo">
              {/* Object URL, revoked on close. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={receiptUrl} alt="" />
              {scanning && <span className={styles.scanShimmer} />}
            </a>
          )}
          {(scanning || scanStatus) && (
            <p className={styles.scanStatus} aria-live="polite">
              {scanning ? <><span className={styles.spinner} /> Reading receipt…</> : scanStatus}
            </p>
          )}

          <div className={styles.amount}>
            <input inputMode="decimal" value={amount} placeholder="0" aria-label="Amount" autoComplete="off"
              autoFocus={!capture && !draft.version}
              onChange={event => setAmount(event.target.value.replace(/[^\d.,]/g, ""))}
              style={{ width: Math.max(1, amount.length || 1) + 0.6 + "ch" }} />
            <label className={styles.currency}>
              <span>{currency}</span>
              <svg width="10" height="10" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg>
              <select value={currency} aria-label="Currency" onChange={event => setCurrency(event.target.value as Currency)}>
                {currencies.map(code => <option key={code} value={code}>{currencyNames[code]} ({code})</option>)}
              </select>
            </label>
          </div>

          <ul className={styles.group}>
            {!transfer && (
              <li className={styles.fieldRow}>
                <input value={title} onChange={event => setTitle(event.target.value)} maxLength={100}
                  placeholder="What was it for?" aria-label="Description" enterKeyHint="done" />
              </li>
            )}
            <li className={styles.fieldRow}>
              <span>Date</span>
              <input type="date" value={day} max="2099-12-31" onChange={event => setDay(event.target.value)} required />
            </li>
          </ul>

          <h3 className={styles.sectionHeader}>{transfer ? "From" : "Paid by"}</h3>
          <div className={styles.groupBox}>
            <People people={people} selected={payer === null ? [] : [payer]} label="Paid by"
              onToggle={id => setPayer(id === payer && !transfer ? null : id)} />
          </div>

          {transfer ? (
            <>
              <h3 className={styles.sectionHeader}>To</h3>
              <div className={styles.groupBox}>
                <People people={people} selected={members.slice(0, 1)} label="Paid to"
                  onToggle={id => setMembers([id])} />
              </div>
            </>
          ) : (
            <>
              <div className={styles.sectionHeaderRow}>
                <h3 className={styles.sectionHeader}>Split</h3>
                <div className={styles.segmentSmall} role="tablist">
                  <button type="button" role="tab" aria-selected={!itemized} onClick={() => setItemized(false)}>Evenly</button>
                  <button type="button" role="tab" aria-selected={itemized} onClick={() => {
                    setItemized(true);
                    if (!items.length) addItem();
                  }}>By Item</button>
                </div>
              </div>

              {!itemized ? (
                <div className={styles.groupBox}>
                  <People people={people} selected={members} label="Split between"
                    onToggle={id => setMembers(toggle(members, id))} />
                  <button type="button" className={styles.allButton} aria-pressed={members.length === people.length}
                    onClick={() => setMembers(members.length === people.length ? [] : allMembers)}>
                    All four
                  </button>
                </div>
              ) : (
                <>
                  <ul className={styles.group}>
                    {items.map(item => (
                      <li key={item.id} className={styles.item}>
                        <div className={styles.itemTop}>
                          <button type="button" className={styles.itemRemove} aria-label={"Remove " + (item.title || "item")}
                            onClick={() => setItems(rows => rows.filter(row => row.id !== item.id))}>
                            <Icon name="minus" size={22} />
                          </button>
                          <input value={item.title} placeholder="Dish" maxLength={70} aria-label="Dish"
                            onChange={event => editItem(item.id, { title: event.target.value })} />
                          <input className={styles.itemPrice} inputMode="decimal" value={item.amount} placeholder="0.00"
                            aria-label="Price" onChange={event => editItem(item.id, { amount: event.target.value.replace(/[^\d.,]/g, "") })} />
                        </div>
                        <div className={styles.itemPeople} role="group" aria-label="Who had it">
                          {people.map((name, id) => (
                            <button key={name} type="button" aria-pressed={item.members.includes(id)} aria-label={name}
                              onClick={() => editItem(item.id, { members: toggle(item.members, id) })}>
                              <Avatar name={name} index={id} size={30} />
                              <span>{name}</span>
                            </button>
                          ))}
                        </div>
                      </li>
                    ))}
                    {items.length < 30 && (
                      <li><button type="button" className={styles.rowAdd} onClick={() => addItem()}>
                        <Icon name="plus" size={22} /> Add Item
                      </button></li>
                    )}
                  </ul>
                  {remainder !== null && remainder > 0 && items.length < 30 && (
                    <p className={styles.sectionFooter}>
                      {fmt(remainder, currency)} left — tax or tip?{" "}
                      <button type="button" className={styles.inlineLink}
                        onClick={() => addItem("Tax & Tip", (remainder / 100).toFixed(2))}>Split it evenly</button>
                    </p>
                  )}
                </>
              )}

              {costs.size > 0 && (
                <>
                  <h3 className={styles.sectionHeader}>Each Person</h3>
                  <ul className={styles.group}>
                    {people.map((name, id) => costs.has(id) && (
                      <li key={name} className={styles.fieldRow}>
                        <span>{name}{id === payer ? <span className={styles.muted}> · paid</span> : null}</span>
                        <span className={styles.muted}>{fmt(costs.get(id)!, currency)}</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </>
          )}

          {(error || missing) && (
            <p className={error ? styles.formError : styles.sectionFooter} role={error ? "alert" : undefined}>
              {error || missing}
            </p>
          )}
          {pending && !missing && (
            <p className={styles.sectionFooter}>No total yet. It’s saved for later and left out of balances.</p>
          )}

          {draft.version && (
            <ul className={styles.group} style={{ marginTop: 28 }}>
              <li>
                <button type="button" className={styles.rowDestructive} disabled={saving}
                  onClick={() => confirmDelete ? void remove() : setConfirmDelete(true)}>
                  {confirmDelete ? "Tap Again to Delete" : transfer ? "Delete Payment" : "Delete Expense"}
                </button>
              </li>
            </ul>
          )}
          <button type="submit" hidden />
        </form>
      </section>
    </div>
  );
}
