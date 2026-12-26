import React, { useState } from 'react';
import { formatNaira } from '../lib/rate';
import { DUNE_A, DUNE_B, canvasFonts, canvasToPng, drawSandFooter, sharePicture } from '../lib/sharePicture';

/**
 * "Share your cash out" (board Six ideas, 26 Dec 2026): after a paid cash out, a picture for WhatsApp Status that
 * shows it works. The amount is on unless the person switches it off. Never the wallet, the bank or the account.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'June', 'July', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];
export const shareDate = (ts: number) => {
  const d = new Date(ts);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};

export async function drawCashOutPicture(naira: number | null, ts: number): Promise<Blob> {
  const W = 1080;
  const H = 1920;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  await canvasFonts();
  const font = (w: number, s: number) => `${w} ${s}px Manrope, system-ui, sans-serif`;
  ctx.fillStyle = '#bcaef9';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#1c1434';
  ctx.font = font(800, 54);
  ctx.fillText('GoodCash', 90, 170);
  ctx.font = font(700, 44);
  ctx.textAlign = 'right';
  ctx.fillText(shareDate(ts), W - 90, 170);
  ctx.textAlign = 'left';

  ctx.font = font(700, 64);
  ctx.fillText('Cashed out to my bank', 90, 640);
  const big = naira != null ? formatNaira(naira) : 'with GoodCash';
  let size = naira != null ? 230 : 150;
  ctx.font = font(800, size);
  while (ctx.measureText(big).width > W - 180 && size > 70) {
    size -= 10;
    ctx.font = font(800, size);
  }
  ctx.fillText(big, 84, 640 + size * 1.05);

  // The Paid tag
  const tagY = 640 + size * 1.05 + 70;
  ctx.font = font(700, 46);
  const tw = ctx.measureText('Paid').width + 70;
  ctx.fillStyle = '#d9f9e8';
  ctx.beginPath();
  ctx.roundRect(90, tagY, tw, 84, 42);
  ctx.fill();
  ctx.fillStyle = '#0b6b3f';
  ctx.fillText('Paid', 125, tagY + 58);

  drawSandFooter(ctx, W, H);
  return canvasToPng(c);
}

export const ShareCashOut: React.FC<{
  naira: number | null;
  timestamp: number;
  /** For tests */
  share?: (naira: number | null, ts: number, mode: 'share' | 'save') => Promise<'shared' | 'saved'>;
}> = ({ naira, timestamp, share }) => {
  const [showAmount, setShowAmount] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const amount = showAmount && naira != null ? naira : null;

  const go = async (mode: 'share' | 'save') => {
    setMsg(null);
    setBusy(true);
    try {
      const done = share
        ? await share(amount, timestamp, mode)
        : await sharePicture(await drawCashOutPicture(amount, timestamp), 'my-goodcash-cash-out.png', 'Cashed out to my bank with GoodCash. goodcash.xyz', mode);
      if (done === 'saved') setMsg('Picture saved.');
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') setMsg("Couldn't make the picture. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="gc-shareco" aria-label="Share your cash out">
      <div className="gc-shareco__pic" aria-hidden="true">
        <svg viewBox="0 0 780 200" preserveAspectRatio="none" className="gc-shareco__d1"><path d={DUNE_B} fill="#9d82f0" /></svg>
        <svg viewBox="0 0 780 200" preserveAspectRatio="none" className="gc-shareco__d2"><path d={DUNE_A} fill="#8463e8" /></svg>
        <b className="gc-shareco__brand">GoodCash</b>
        <span className="gc-shareco__lab">Cashed out to my bank</span>
        <span className="gc-shareco__amt">{amount != null ? formatNaira(amount) : 'with GoodCash'}</span>
        <span className="gc-shareco__site">goodcash.xyz</span>
      </div>
      {naira != null && (
        <label className="gc-shareco__toggle">
          <span>Show the amount</span>
          <input type="checkbox" checked={showAmount} onChange={(e) => setShowAmount(e.target.checked)} />
        </label>
      )}
      <div className="gc-shareco__btns">
        <button type="button" className="gc-btn gc-hit" onClick={() => void go('share')} disabled={busy} aria-busy={busy}>Share it</button>
        <button type="button" className="gc-btn gc-btn--white gc-hit" onClick={() => void go('save')} disabled={busy}>Save picture</button>
      </div>
      {msg && <p className="gc-shareco__msg" role="status">{msg}</p>}
    </section>
  );
};
