"use client";

import { useState, type FormEvent } from "react";
import { isDisplayCurrency, validExchangeRate, type Ledger } from "@/lib/trip-split/ledger";
import { api, readError, tokenPattern } from "./client";
import styles from "./trip-split.module.css";

const defaultPeople = ["Person 1", "Person 2", "Person 3", "Person 4"];

export default function TripAccess({ problem }: { problem?: string }) {
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError("");
    setSaving(true);
    try {
      const response = await api("", "", {
        action: "create",
        title: form.get("title"),
        people: form.getAll("person"),
      }, { "X-Trip-Setup-Key": String(form.get("key")).trim() });
      const group: Ledger & { invite: string } = await response.json();
      window.location.hash = group.invite;
    } catch (error) {
      setError(readError(error));
    } finally {
      setSaving(false);
    }
  }

  function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const link = String(form.get("link")).trim();
    const token = link.split("#").at(-1) ?? "";
    if (!tokenPattern.test(token)) {
      setError("That link doesn’t look right. Paste the whole invite link.");
      return;
    }

    const destination = new URL(window.location.pathname, window.location.origin);
    destination.hash = token;
    if (link.includes("#")) {
      try {
        const preferences = new URL(link, destination).searchParams;
        const currency = preferences.get("currency") ?? "";
        const rate = preferences.get("mxnPerUsd") ?? "";
        if (isDisplayCurrency(currency)) destination.searchParams.set("currency", currency);
        if (validExchangeRate(Number(rate))) destination.searchParams.set("mxnPerUsd", rate);
      } catch {
        // The token alone still opens the trip when the surrounding URL cannot be parsed.
      }
    }

    setError("");
    if (destination.href === window.location.href) window.location.reload();
    else window.location.assign(destination.href);
  }

  return (
    <div className={styles.shell}>
      <div className={styles.welcome}>
        <span className={styles.appIcon} aria-hidden="true">
          <svg width="38" height="38" viewBox="0 0 24 24"><path d="M7 4.5h10a1.5 1.5 0 0 1 1.5 1.5v14l-2.25-1.5L14 20l-2-1.5-2 1.5-2.25-1.5L5.5 20V6A1.5 1.5 0 0 1 7 4.5Z" fill="none" stroke="#fff" strokeWidth="1.7" strokeLinejoin="round" /><path d="M9 9h6M9 12.5h6" stroke="#fff" strokeWidth="1.7" strokeLinecap="round" /></svg>
        </span>
        <h1>Trip Split</h1>
        <p>Snap a receipt, pick who paid, and see who owes what.</p>
      </div>

      <form onSubmit={join}>
        <ul className={styles.group}>
          <li className={styles.fieldRow}>
            <input name="link" required autoCapitalize="none" autoComplete="off" autoCorrect="off"
              placeholder="Paste invite link" aria-label="Invite link" />
          </li>
        </ul>
        {(problem || error) && <p role="alert" className={styles.formError}>{error || problem}</p>}
        <button type="submit" className={styles.bigButton}>Open Trip</button>
      </form>

      <details className={styles.create}>
        <summary>New Trip</summary>
        <form onSubmit={create}>
          <h3 className={styles.sectionHeader}>Trip</h3>
          <ul className={styles.group}>
            <li className={styles.fieldRow}>
              <input name="title" defaultValue="Cancún" maxLength={70} required aria-label="Trip name" />
            </li>
          </ul>
          <h3 className={styles.sectionHeader}>People</h3>
          <ul className={styles.group}>
            {defaultPeople.map((name, index) => (
              <li key={index} className={styles.fieldRow}>
                <input name="person" placeholder={name} aria-label={name} maxLength={35} required />
              </li>
            ))}
          </ul>
          <h3 className={styles.sectionHeader}>Setup Key</h3>
          <ul className={styles.group}>
            <li className={styles.fieldRow}>
              <input name="key" type="password" autoComplete="off" required aria-label="Setup key" placeholder="Required" />
            </li>
          </ul>
          <button type="submit" className={styles.bigButton} disabled={saving}>{saving ? "Creating…" : "Create Trip"}</button>
        </form>
      </details>
    </div>
  );
}
