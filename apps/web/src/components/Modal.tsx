import React, { useEffect, useRef } from 'react';
import { Icon } from './Icon';

interface ModalProps {
  /** Spoken name of the pop-up for screen readers. */
  label: string;
  title: string;
  onClose: () => void;
  /** Aria label for the close button. */
  closeLabel?: string;
  /** Buttons that stay pinned at the bottom of the pop-up. */
  footer?: React.ReactNode;
  /** Stack order, so a pop-up opened from another sits on top of it. */
  z?: number;
  /** Kept for older callers; every pop-up is now white */
  tone?: 'lilac' | 'white';
  /** 'lg' for long forms and receipts (Add G$, cash out details): a little wider on desktop.
   *  'sm' for a short ask (Support GoodCash): narrower, centred, with an optional round icon above the title. */
  size?: 'sm' | 'md' | 'lg';
  /** Shown in a round badge above the title ('sm' only) */
  icon?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * The one pop-up frame used everywhere in GoodCash (Purple sand): a soft purple-tinted backdrop, a white card with
 * rounded corners and a soft shadow, a round close button, a body that scrolls on its own, and the buttons pinned
 * at the bottom. On desktop it is a centred box, 480px wide (560px for 'lg'). On phones (under 768px) it is a bottom
 * sheet (board "GoodCash words and screens", 26 Dec 2026, as in the money apps people use every day): it slides up,
 * has a grab handle, keeps clear of the home bar, and closes with a swipe down on its top, a tap outside, Close or Esc.
 */
export const Modal: React.FC<ModalProps> = ({ label, title, onClose, closeLabel = 'Close', footer, z = 60, size = 'md', icon, children }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Swipe down on the top of the sheet to close it (phones). Only the handle and title row listen, so scrolling the
  // body never closes it by mistake.
  const sheet = useRef<HTMLDivElement>(null);
  const startY = useRef<number | null>(null);
  const onTouchStart = (e: React.TouchEvent) => { startY.current = e.touches[0].clientY; };
  const onTouchMove = (e: React.TouchEvent) => {
    if (startY.current === null || !sheet.current) return;
    const dy = Math.max(0, e.touches[0].clientY - startY.current);
    sheet.current.style.transform = dy ? `translateY(${dy}px)` : '';
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    if (startY.current === null) return;
    const dy = e.changedTouches[0].clientY - startY.current;
    startY.current = null;
    if (sheet.current) sheet.current.style.transform = '';
    if (dy > 80) onClose();
  };

  return (
    <div className="gc gc-modal-backdrop" style={{ zIndex: z }} role="dialog" aria-modal="true" aria-label={label} onClick={onClose}>
      <div ref={sheet} className={`gc-modal gc-modal--${size}`} onClick={(e) => e.stopPropagation()}>
        <div className="gc-modal__grab" aria-hidden="true" onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} />
        <div className="gc-modal__head" onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}>
          {size === 'sm' && icon && <span className="gc-modal__badge" aria-hidden="true">{icon}</span>}
          <h2 className="gc-modal__title">{title}</h2>
          <button type="button" onClick={onClose} aria-label={closeLabel} className="gc-modal__close gc-hit">
            <Icon name="close" size={20} />
          </button>
        </div>
        <div className="gc-modal__body">{children}</div>
        {footer && <div className="gc-modal__foot">{footer}</div>}
      </div>
    </div>
  );
};

export default Modal;
