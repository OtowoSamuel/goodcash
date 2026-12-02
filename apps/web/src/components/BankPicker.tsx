import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './Icon';
import type { BankInstitution } from '../lib/useOffRamp';

/**
 * Our own bank chooser (instead of the phone's built-in dropdown): a button that opens a searchable list right
 * underneath it (never a second pop-up on top of the current one), with the banks most people use pinned at the top.
 */

/** Names as the partner's list spells them. Matched case-insensitively; missing ones are simply skipped. */
const POPULAR = [
  'OPay',
  'PalmPay',
  'Moniepoint MFB',
  'Kuda Microfinance Bank',
  'Guaranty Trust Bank',
  'Access Bank',
  'Zenith Bank',
  'First Bank Of Nigeria',
  'United Bank for Africa',
  'Wema Bank',
];

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/** Popular banks first (in our order), then the rest A-Z; filtered by the search text. */
export function sortAndFilterBanks(banks: BankInstitution[], query: string): { popular: BankInstitution[]; rest: BankInstitution[] } {
  const q = norm(query);
  const match = (b: BankInstitution) => !q || norm(b.name).includes(q);
  const popularSet = new Map(POPULAR.map((n, i) => [norm(n), i]));
  const popular = banks
    .filter((b) => popularSet.has(norm(b.name)) && match(b))
    .sort((a, b) => popularSet.get(norm(a.name))! - popularSet.get(norm(b.name))!);
  const rest = banks
    .filter((b) => !popularSet.has(norm(b.name)) && match(b))
    .sort((a, b) => a.name.trim().localeCompare(b.name.trim()));
  return { popular, rest };
}

interface Props {
  banks: BankInstitution[];
  loading?: boolean;
  value: string;
  onChange: (code: string) => void;
  /** Spoken label for the button */
  label?: string;
  z?: number;
  /** Opens the list over the page (the Cash out page). In a pop-up it opens in line, so it is never cut off. */
  overlay?: boolean;
}

const Row: React.FC<{ bank: BankInstitution; selected: boolean; onPick: () => void }> = ({ bank, selected, onPick }) => (
  <button type="button" aria-pressed={selected} onClick={onPick} className={`gc-bankrow ${selected ? 'gc-bankrow--on' : ''}`}>
    <span aria-hidden className="gc-bankrow__mark">{bank.name.trim().charAt(0).toUpperCase()}</span>
    <span className="gc-bankrow__name">{bank.name.trim()}</span>
    {selected && <Icon name="check" size={18} />}
  </button>
);

export const BankPicker: React.FC<Props> = ({ banks, loading = false, value, onChange, label = 'Bank', z = 95, overlay = false }) => {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const selected = banks.find((b) => b.code === value) ?? null;
  const { popular, rest } = useMemo(() => sortAndFilterBanks(banks, query), [banks, query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setTimeout(() => searchRef.current?.focus({ preventScroll: true }), 50);
    }
  }, [open]);

  // Clicking elsewhere or Escape closes the list
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc, true);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc, true);
    };
  }, [open]);

  const pick = (code: string) => {
    onChange(code);
    setOpen(false);
  };

  return (
    <div ref={boxRef} className="gc-bankp">
      <button
        type="button"
        aria-label={label}
        aria-haspopup="listbox" aria-expanded={open}
        disabled={loading}
        onClick={(e) => {
          // No room under the button (above the page footer): open upward instead
          const r = e.currentTarget.getBoundingClientRect();
          setUp(overlay && window.innerHeight - r.bottom < 440 && r.top > 400);
          setOpen((v) => !v);
        }}
        className="gc-field gc-bankp__btn gc-hit"
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: selected ? '#111' : '#6b6585' }}>
          {loading ? 'Loading banks…' : selected ? selected.name.trim() : 'Choose your bank'}
        </span>
        <Icon name="chevronDown" size={18} />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Banks"
          className={`gc-bankp__list ${overlay ? 'gc-bankp__list--over' : ''} ${up ? 'gc-bankp__list--up' : ''}`}
          style={overlay ? { zIndex: z } : undefined}
        >
          <input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search banks"
            aria-label="Search banks"
            className="gc-field"
          />
          <div className="gc-bankp__scroll">
            {popular.length > 0 && (
              <>
                <div className="gc-lab">{query ? 'Popular matches' : 'Popular'}</div>
                {popular.map((b) => (
                  <Row key={b.code} bank={b} selected={b.code === value} onPick={() => pick(b.code)} />
                ))}
              </>
            )}
            {rest.length > 0 && (
              <>
                <div className="gc-lab">{query ? 'Other matches' : 'All banks'}</div>
                {rest.map((b) => (
                  <Row key={b.code} bank={b} selected={b.code === value} onPick={() => pick(b.code)} />
                ))}
              </>
            )}
            {popular.length + rest.length === 0 && <div className="gc-note">No bank matches “{query}”. Check the spelling.</div>}
          </div>
        </div>
      )}
    </div>
  );
};

export default BankPicker;
