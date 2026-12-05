import * as React from 'react';
import styles from './ui.module.scss';

export interface ITab { key: string; label: string; }
export interface ITabsProps { tabs: ReadonlyArray<ITab>; selected: string; onChange: (key: string) => void; label: string; }

/** Tablist with roving tabindex and arrow-key navigation. */
export const Tabs: React.FC<ITabsProps> = ({ tabs, selected, onChange, label }) => {
  const refs = React.useRef<{ [key: string]: HTMLButtonElement | undefined }>({});
  const move = (index: number): void => {
    const next = tabs[(index + tabs.length) % tabs.length];
    onChange(next.key);
    const el = refs.current[next.key];
    if (el) { el.focus(); }
  };
  return (
    <div role="tablist" aria-label={label} className={styles.tabs}>
      {tabs.map((t, i) => (
        <button
          key={t.key}
          type="button"
          role="tab"
          id={'tab-' + t.key}
          aria-selected={t.key === selected}
          tabIndex={t.key === selected ? 0 : -1}
          ref={(el) => { refs.current[t.key] = el || undefined; }}
          className={t.key === selected ? styles.tab + ' ' + styles.tabActive : styles.tab}
          onClick={() => onChange(t.key)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') { e.preventDefault(); move(i + 1); }
            if (e.key === 'ArrowLeft') { e.preventDefault(); move(i - 1); }
            if (e.key === 'Home') { e.preventDefault(); move(0); }
            if (e.key === 'End') { e.preventDefault(); move(tabs.length - 1); }
          }}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
};
