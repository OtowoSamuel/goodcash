import React from 'react';
import { DuotoneIcon, type DuotoneIconName } from './DuotoneIcon';

export type MobileTab = 'home' | 'cashout' | 'history';

interface MobileBottomNavProps {
  active: MobileTab;
  onNavigate: (tab: MobileTab) => void;
}

const TABS: { id: MobileTab; label: string; icon: DuotoneIconName }[] = [
  { id: 'home', label: 'Home', icon: 'house' },
  { id: 'cashout', label: 'Cash out', icon: 'cashOut' },
  { id: 'history', label: 'History', icon: 'history' },
];

/** Bottom tab bar shared by the mobile Home and History screens. */
export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({ active, onNavigate }) => (
  <>
  {/* A solid strip behind the floating bar, so page content slides under it cleanly instead of showing through */}
  <div className="gc-nav-backdrop md:!hidden" aria-hidden="true" />
  <nav
    aria-label="Bottom navigation"
    className="gc-nav fixed bottom-6 left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] max-w-[420px] z-50 md:!hidden"
  >
    {TABS.map((tab) => (
      <button
        key={tab.id}
        type="button"
        onClick={() => onNavigate(tab.id)}
        aria-current={active === tab.id ? 'page' : undefined}
        className={active === tab.id ? 'gc-nav__item gc-nav__item--on' : 'gc-nav__item'}
      >
        <DuotoneIcon name={tab.icon} />
        <span>{tab.label}</span>
      </button>
    ))}
  </nav>
  </>
);

export default MobileBottomNav;
