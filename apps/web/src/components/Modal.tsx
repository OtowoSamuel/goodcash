import React, { useEffect } from 'react';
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
 * at the bottom. Phones and desktops share it; on desktop it is 480px wide (560px for 'lg').
 */
export const Modal: React.FC<ModalProps> = ({ label, title, onClose, closeLabel = 'Close', footer, z = 60, size = 'md', icon, children }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="gc gc-modal-backdrop" style={{ zIndex: z }} role="dialog" aria-modal="true" aria-label={label} onClick={onClose}>
      <div className={`gc-modal gc-modal--${size}`} onClick={(e) => e.stopPropagation()}>
        <div className="gc-modal__head">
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
