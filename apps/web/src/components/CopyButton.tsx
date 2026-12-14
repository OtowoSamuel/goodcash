import React, { useEffect, useState } from 'react';

/** Copies text with one tap and says "Copied" for 2 seconds. If the browser refuses, the text is selected instead. */
export const CopyButton: React.FC<{ text: string; label?: string; selectTarget?: () => HTMLElement | null }> = ({ text, label = 'Copy', selectTarget }) => {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 2000);
    return () => clearTimeout(t);
  }, [done]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setDone(true);
    } catch {
      const el = selectTarget?.();
      if (el) {
        const range = document.createRange();
        range.selectNodeContents(el);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
      }
    }
  };
  return (
    <button type="button" className={`gc-copybtn gc-hit${done ? ' gc-copybtn--done' : ''}`} onClick={() => void copy()} aria-live="polite">
      {done ? 'Copied' : label}
    </button>
  );
};
