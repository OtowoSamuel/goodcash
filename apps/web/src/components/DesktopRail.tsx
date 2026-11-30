import React from 'react';
import { DuotoneIcon, type DuotoneIconName } from './DuotoneIcon';

export type DesktopTab = 'home' | 'cashout' | 'history';

const ITEMS: { id: DesktopTab; label: string; icon: DuotoneIconName }[] = [
  { id: 'home', label: 'Home', icon: 'house' },
  { id: 'cashout', label: 'Cash out', icon: 'cashOut' },
  { id: 'history', label: 'History', icon: 'history' },
];

interface DesktopRailProps {
  active: string;
  onSelect: (tab: DesktopTab) => void;
}

/** Desktop navigation: a quiet column of icons on the left, the same three places as the phone's tab bar. */
export const DesktopRail: React.FC<DesktopRailProps> = ({ active, onSelect }) => (
  <nav className="gc-rail" aria-label="Main">
    {ITEMS.map((item) => (
      <button
        key={item.id}
        type="button"
        className={`gc-rail__item${active === item.id ? ' gc-rail__item--on' : ''}`}
        aria-current={active === item.id ? 'page' : undefined}
        onClick={() => onSelect(item.id)}
      >
        <DuotoneIcon name={item.icon} size={24} />
        <span className="gc-rail__label">{item.label}</span>
      </button>
    ))}
  </nav>
);

export default DesktopRail;
