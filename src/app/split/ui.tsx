// Small shared pieces for the iOS-style Trip Split screens:
// SF Symbol–like glyphs, avatars, the people picker and money formatting.
import styles from "./trip-split.module.css";

type IconName = "plus" | "camera" | "share" | "chevron" | "check" | "xmark" | "minus" | "photo";

const paths: Record<IconName, React.ReactNode> = {
  plus: <><circle cx="12" cy="12" r="10" fill="currentColor" /><path d="M12 7.5v9M7.5 12h9" stroke="var(--ios-on-tint)" strokeWidth="2" strokeLinecap="round" /></>,
  camera: <><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.6l1.2-1.7c.3-.4.7-.6 1.2-.6h3c.5 0 .9.2 1.2.6L15.9 6h1.6A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5v-8Z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" /><circle cx="12" cy="12.3" r="3.3" fill="none" stroke="currentColor" strokeWidth="1.7" /></>,
  share: <><path d="M12 3.5v11M8.5 7 12 3.5 15.5 7" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /><path d="M9 10.5H7.5A1.5 1.5 0 0 0 6 12v6.5A1.5 1.5 0 0 0 7.5 20h9a1.5 1.5 0 0 0 1.5-1.5V12a1.5 1.5 0 0 0-1.5-1.5H15" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></>,
  chevron: <path d="m9.5 6 6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />,
  check: <path d="m6.5 12.5 3.5 3.5 7.5-8" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />,
  xmark: <><circle cx="12" cy="12" r="10" fill="currentColor" /><path d="m9 9 6 6m0-6-6 6" stroke="var(--ios-sheet)" strokeWidth="2" strokeLinecap="round" /></>,
  minus: <><circle cx="12" cy="12" r="10" fill="currentColor" /><path d="M7.5 12h9" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" /></>,
  photo: <><rect x="3.5" y="5" width="17" height="14" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.7" /><circle cx="9" cy="10" r="1.6" fill="currentColor" /><path d="m4 17 5-4.5 3.5 3 3-2.5L20 17" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" /></>,
};

export function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">{paths[name]}</svg>;
}

export function Avatar({ name, index, size = 32 }: { name: string; index: number; size?: number }) {
  return (
    <span className={styles.avatar} data-color={index} style={{ width: size, height: size, fontSize: size * 0.42 }} aria-hidden="true">
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

/** A row of tappable people, like the AirDrop / share-sheet strip. */
export function People({ people, selected, onToggle, label }: {
  people: string[];
  selected: number[];
  onToggle: (index: number) => void;
  label: string;
}) {
  const chosen = new Set(selected);
  return (
    <div className={styles.people} role="group" aria-label={label}>
      {people.map((name, index) => {
        const on = chosen.has(index);
        return (
          <button key={name} type="button" className={styles.person} aria-pressed={on} onClick={() => onToggle(index)}>
            <span className={styles.personFace}>
              <Avatar name={name} index={index} size={52} />
              {on && <span className={styles.personCheck}><Icon name="check" size={13} /></span>}
            </span>
            <span className={styles.personName}>{name}</span>
          </button>
        );
      })}
    </div>
  );
}
