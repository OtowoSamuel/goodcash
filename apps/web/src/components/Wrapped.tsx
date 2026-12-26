import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './Icon';
import { avatarUrl } from '../lib/profile';
import {
  STYLE_TEXT,
  bestMonth,
  cardsFor,
  dayMonth,
  fetchWrapped,
  lagosDay,
  longMonth,
  monthsUsed,
  naira,
  peopleLine,
  ridgePath,
  shortMonth,
  type WrappedCard,
  type WrappedYear,
} from '../lib/wrapped';

/**
 * "Your 2026 with GoodCash" (board Wrapped v3): the Home card and the full-screen story. One fact per card, as big as
 * the screen allows, on its own colour from the Purple sand palette. Tap the right side for the next card, the left
 * side to go back. Cards move on by themselves unless the phone asks for reduced motion.
 */

const DUNE_A = 'M0 80 C80 30 150 20 195 50 S310 130 390 80 C470 30 540 20 585 50 S700 130 780 80 L780 200 L0 200 Z';
const DUNE_B = 'M0 60 C65 40 130 30 195 45 S325 80 390 60 C455 40 520 30 585 45 S715 80 780 60 L780 200 L0 200 Z';
const CARD_MS = 7000;

const Dune: React.FC<{ d: string; fill: string; className: string }> = ({ d, fill, className }) => (
  <svg aria-hidden="true" className={className} viewBox="0 0 780 200" preserveAspectRatio="none"><path d={d} fill={fill} /></svg>
);

/** Home card from 27 Dec to 7 Jan: a small dune scene that opens the story */
export const WrappedHomeCard: React.FC<{ onOpen: () => void; onHide: () => void }> = ({ onOpen, onHide }) => (
  <div className="gc-wrhome" data-testid="wrapped-card">
    <Dune d={DUNE_B} fill="#9d82f0" className="gc-wrhome__d1" />
    <Dune d={DUNE_A} fill="#8463e8" className="gc-wrhome__d2" />
    <button type="button" className="gc-wrhome__open gc-hit" onClick={onOpen}>
      <b>Your 2026 is ready</b>
      <span className="gc-wrhome__go">See your year</span>
    </button>
    <button type="button" className="gc-wrhome__x gc-hit" aria-label="Hide your 2026" onClick={onHide}><Icon name="close" size={18} /></button>
  </div>
);

function useReducedMotion(): boolean {
  const [r, setR] = useState(() => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    if (typeof matchMedia === 'undefined') return;
    const q = matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setR(q.matches);
    q.addEventListener?.('change', on);
    return () => q.removeEventListener?.('change', on);
  }, []);
  return r;
}

/** Font size for one word so it fills the card's width without running off (Manrope 800 is about 0.6em a letter) */
const fit = (word: string, max: number) => `${Math.min(max, 160 / Math.max(1, word.length))}cqw`;

interface StoryProps {
  wallet: string;
  name: string | null;
  avatar: number | null;
  onClose: () => void;
  onCashOut: () => void;
  /** For tests */
  load?: (wallet: string) => Promise<WrappedYear | null>;
  share?: (y: WrappedYear, opts: ShareOpts, mode: 'share' | 'save') => Promise<void>;
}

export const WrappedStory: React.FC<StoryProps> = ({ wallet, name, avatar, onClose, onCashOut, load = fetchWrapped, share = shareYear }) => {
  const [year, setYear] = useState<WrappedYear | null | 'loading'>('loading');
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const [showNaira, setShowNaira] = useState(false);
  const [shareMsg, setShareMsg] = useState<string | null>(null);
  const reduced = useReducedMotion();
  const box = useRef<HTMLDivElement>(null);

  const read = useCallback(() => {
    setYear('loading');
    void load(wallet).then((y) => setYear(y));
  }, [load, wallet]);
  useEffect(read, [read]);
  // Like the shared Modal: focus starts in the story, the page behind stays still, and focus goes back after
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    box.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      before?.focus?.();
    };
  }, []);

  const cards: WrappedCard[] = useMemo(() => (year && year !== 'loading' ? cardsFor(year) : []), [year]);
  const last = cards.length - 1;
  const card = cards[Math.min(i, last)];
  const next = useCallback(() => setI((n) => (n < last ? n + 1 : n)), [last]);
  const prev = useCallback(() => setI((n) => (n > 0 ? n - 1 : n)), []);

  // Move on by itself, never past the share card, never with reduced motion
  useEffect(() => {
    if (reduced || paused || i >= last || !cards.length) return;
    const t = setTimeout(next, CARD_MS);
    return () => clearTimeout(t);
  }, [i, last, paused, reduced, next, cards.length]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Tab' && box.current) {
      // Keep Tab inside the story
      const f = [...box.current.querySelectorAll<HTMLElement>('button, input, [href]')].filter((el) => !el.hasAttribute('disabled'));
      if (!f.length) return;
      const first = f[0];
      const lastEl = f[f.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === box.current)) { e.preventDefault(); lastEl.focus(); }
      else if (!e.shiftKey && document.activeElement === lastEl) { e.preventDefault(); first.focus(); }
      return;
    }
    if (e.key === 'Escape') onClose();
    else if (e.key === 'ArrowRight') next();
    else if (e.key === 'ArrowLeft') prev();
  };

  const doShare = async (mode: 'share' | 'save') => {
    if (!year || year === 'loading') return;
    setShareMsg(null);
    try {
      await share(year, { name, avatar, showNaira }, mode);
      if (mode === 'save') setShareMsg('Picture saved.');
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return;
      setShareMsg("Couldn't make the picture. Try Save picture.");
    }
  };

  const head = (
    <div className="gc-wr__head">
      <b>GoodCash</b>
      <span>2026</span>
      <button type="button" className="gc-wr__close gc-hit" aria-label="Close" onClick={onClose}><Icon name="close" size={22} /></button>
    </div>
  );
  const y = year && year !== 'loading' ? year : null;
  const best = y ? bestMonth(y) : null;
  const handle = name ? `@${name}` : null;
  // A two-word style ("Big mover") goes on two lines, each as big as its longest word allows
  const styleWords = y ? STYLE_TEXT[y.style].name.split(' ') : [];
  const longest = styleWords.reduce((a, w) => (w.length > a.length ? w : a), '');
  const styleSize = fit(longest, 29);
  const shareSize = fit(longest, 27);

  return (
    <div className="gc-wr" role="dialog" aria-modal="true" aria-label="Your 2026 with GoodCash" tabIndex={-1} ref={box} onKeyDown={onKey}>
      <div className="gc-wr__stage">
        {year === 'loading' && (
          <div className="gc-wr__card gc-wr__card--sky gc-wr__wait" role="status">
            {head}
            <Dune d={DUNE_B} fill="#9d82f0" className="gc-wr__dune gc-wr__dune--b" />
            <Dune d={DUNE_A} fill="#8463e8" className="gc-wr__dune gc-wr__dune--a" />
            <p className="gc-wr__lead">Getting your year…</p>
          </div>
        )}
        {year === null && (
          <div className="gc-wr__card gc-wr__card--page gc-wr__wait" role="alert">
            {head}
            <p className="gc-wr__lead">We couldn't get your year right now.</p>
            <button type="button" className="gc-btn gc-hit gc-wr__retry" onClick={read}>Try again</button>
          </div>
        )}
        {y && card && (
          <div
            className={`gc-wr__card gc-wr__card--${CARD_BG[card]}`}
            aria-live="polite"
            onPointerDown={() => setPaused(true)}
            onPointerUp={() => setPaused(false)}
            onPointerCancel={() => setPaused(false)}
            onPointerLeave={() => setPaused(false)}
          >
            {cards.length > 1 && (
              <div className="gc-wr__bars" aria-hidden="true">
                {cards.map((c, n) => (
                  <span key={c} className="gc-wr__bar">
                    <span className={`gc-wr__fill${n < i ? ' is-done' : n === i ? ` is-now${reduced ? ' is-still' : ''}${paused ? ' is-paused' : ''}` : ''}`} style={n === i && !reduced ? { animationDuration: `${CARD_MS}ms` } : undefined} />
                  </span>
                ))}
              </div>
            )}
            {head}

            {/* Tap zones sit under the content; buttons in the content stay above them */}
            {i > 0 && <button type="button" className="gc-wr__tap gc-wr__tap--prev" aria-label="Previous" onClick={prev} />}
            {i < last && <button type="button" className="gc-wr__tap gc-wr__tap--next" aria-label="Next" onClick={next} />}

            <div className="gc-wr__body">
              {card === 'cover' && (
                <>
                  <p className="gc-wr__giant gc-wr__giant--cover" aria-hidden="true">20<br />26</p>
                  <Dune d={DUNE_A} fill="#9d82f0" className="gc-wr__dune gc-wr__dune--cover1" />
                  <Dune d={DUNE_B} fill="#bcaef9" className="gc-wr__dune gc-wr__dune--cover2" />
                  <div className="gc-wr__foot gc-wr__ink">
                    <p className="gc-wr__lead">Your year with GoodCash{handle ? `, ${handle}` : ''}</p>
                    <p className="gc-wr__small">{reduced ? 'Tap the right side for the next one' : 'Tap to start'}</p>
                  </div>
                </>
              )}
              {card === 'first' && y.first && (
                <>
                  <p className="gc-wr__lead">Your first cash out reached your bank on</p>
                  <p className="gc-wr__giant gc-wr__giant--first gc-wr__purple">{lagosDay(y.first.at).day}<br />{shortMonth(lagosDay(y.first.at).month)}</p>
                  <div className="gc-wr__foot">
                    {y.first.naira ? <p className="gc-wr__money">{naira(y.first.naira)}</p> : null}
                    <span className="gc-wr__paid">Paid</span>
                  </div>
                </>
              )}
              {card === 'count' && (
                <>
                  <p className="gc-wr__lead">You cashed out</p>
                  <p className="gc-wr__giant gc-wr__giant--count" style={{ fontSize: fit(String(y.cashOuts), 100) }}>{y.cashOuts}</p>
                  <Dune d={DUNE_B} fill="#7145d2" className="gc-wr__dune gc-wr__dune--count" />
                  <div className="gc-wr__foot gc-wr__white">
                    <p className="gc-wr__lead">{y.cashOuts === 1 ? 'time this year' : 'times this year'}</p>
                    {y.nairaComplete && <p className="gc-wr__small">{naira(y.totalNaira)} in total. Only you see this.</p>}
                  </div>
                </>
              )}
              {card === 'best' && best && (
                <>
                  <p className="gc-wr__title">{longMonth(best.month)} was your best month</p>
                  <p className="gc-wr__small gc-wr__soft">
                    {best.count} {best.count === 1 ? 'cash out' : 'cash outs'}.
                    {y.biggest ? ` Your biggest this year was ${naira(y.biggest.naira)} on ${dayMonth(y.biggest.at)}.` : ''}
                  </p>
                  <Ridge months={y.months} label={shortMonth(best.month)} />
                  <div className="gc-wr__foot gc-wr__stats">
                    <div><b>{monthsUsed(y)}</b><span>{monthsUsed(y) === 1 ? 'month used' : 'months used'}</span></div>
                    <div><b>{y.cashOuts}</b><span>cash outs</span></div>
                    <div><b>{shortMonth(best.month)}</b><span>best month</span></div>
                  </div>
                </>
              )}
              {card === 'people' && (
                <>
                  <p className="gc-wr__lead">You sent G$ to</p>
                  <div className="gc-wr__people">
                    <span className="gc-wr__giant gc-wr__giant--people gc-wr__purple">{y.people}</span>
                    <span className="gc-wr__peoplew gc-wr__purple">{y.people === 1 ? 'person' : 'people'}</span>
                  </div>
                  <div className="gc-wr__faces" aria-hidden="true">
                    {Array.from({ length: Math.min(3, y.people) }, (_, n) => (
                      <span key={n} className={`gc-wr__face${n % 2 ? ' gc-wr__face--sky' : ''}`}><Icon name="user" size={30} /></span>
                    ))}
                  </div>
                  <div className="gc-wr__foot">
                    <p className="gc-wr__lead">{peopleLine(y)}</p>
                    <p className="gc-wr__small gc-wr__muted">Sharing is caring.</p>
                  </div>
                </>
              )}
              {card === 'style' && (
                <>
                  <p className="gc-wr__lead gc-wr__white">Your 2026 style</p>
                  <div className="gc-wr__echo" aria-hidden="true">
                    {(styleWords.length > 1 ? [1, 2] : [0, 1, 2]).map((n) => (
                      <span key={n} className={`gc-wr__echo${n}`} style={{ fontSize: styleSize }}>
                        {styleWords.map((w, k) => <span key={k} className="gc-wr__line">{w}</span>)}
                      </span>
                    ))}
                  </div>
                  <div className="gc-wr__foot gc-wr__white">
                    <p className="gc-wr__lead">
                      <span className="gc-sr">Your style is {STYLE_TEXT[y.style].name}. </span>
                      {STYLE_TEXT[y.style].line(y)}
                    </p>
                    <p className="gc-wr__small gc-wr__soft">Others: {Object.entries(STYLE_TEXT).filter(([k]) => k !== y.style).map(([, v]) => v.name).join(', ')}.</p>
                  </div>
                </>
              )}
              {card === 'share' && (
                <>
                  <div className="gc-wr__me">
                    {avatar !== null ? <img src={avatarUrl(avatar)} alt="" className="gc-wr__avatar" /> : <span className="gc-wr__face gc-wr__face--sm"><Icon name="user" size={20} /></span>}
                    {handle && <b>{handle}</b>}
                  </div>
                  <p className="gc-wr__lead">
                    {y.cashOuts} {y.cashOuts === 1 ? 'cash out' : 'cash outs'} in 2026.{showNaira && y.nairaComplete ? ` ${naira(y.totalNaira)} to my bank.` : ''} My style is
                  </p>
                  <p className="gc-wr__giant gc-wr__giant--share" style={{ fontSize: shareSize }}>{styleWords.map((w, k) => <span key={k} className="gc-wr__line">{w}</span>)}</p>
                  <Dune d={DUNE_A} fill="#9d82f0" className="gc-wr__dune gc-wr__dune--share" />
                  <div className="gc-wr__sand" />
                  <div className="gc-wr__foot gc-wr__actions">
                    {y.nairaComplete && (
                      <label className="gc-wr__toggle">
                        <span>Show naira amounts</span>
                        <input type="checkbox" checked={showNaira} onChange={(e) => setShowNaira(e.target.checked)} />
                      </label>
                    )}
                    <button type="button" className="gc-wr__share gc-hit" onClick={() => void doShare('share')}>Share my year</button>
                    <button type="button" className="gc-wr__save gc-hit" onClick={() => void doShare('save')}>Save picture</button>
                    {shareMsg && <p className="gc-wr__small" role="status">{shareMsg}</p>}
                  </div>
                </>
              )}
              {card === 'empty' && (
                <>
                  <p className="gc-wr__title">Your first cash out is waiting.</p>
                  <p className="gc-wr__small gc-wr__muted">Send G$ to your bank as naira in a minute.</p>
                  <p className="gc-wr__giant gc-wr__giant--empty" aria-hidden="true">2027</p>
                  <div className="gc-wr__sand gc-wr__sand--flat" />
                  <div className="gc-wr__foot gc-wr__actions">
                    <button type="button" className="gc-wr__share gc-hit" onClick={onCashOut}>Cash out now</button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

const CARD_BG: Record<WrappedCard, string> = { cover: 'purple', first: 'page', count: 'sky', best: 'ink', people: 'lav', style: 'deep', share: 'sky', empty: 'page' };

const Ridge: React.FC<{ months: number[]; label: string }> = ({ months, label }) => {
  const r = ridgePath(months);
  return (
    <div className="gc-wr__ridge" aria-hidden="true">
      <div className="gc-wr__plot">
        <svg viewBox="0 0 780 200" preserveAspectRatio="none"><path d={r.d} fill="#5b39a9" /></svg>
        <span className="gc-wr__peak" style={{ left: `${(r.peak.x / 780) * 100}%`, top: `${(r.peak.y / 200) * 100}%` }}><i>{label}</i></span>
      </div>
      <div className="gc-wr__base" />
    </div>
  );
};

// ---------------------------------------------------------------------------------------------------------------
// The share picture: 1080 x 1920 (a WhatsApp Status), drawn on a canvas. Counts by default; naira only when asked.
// ---------------------------------------------------------------------------------------------------------------

export interface ShareOpts {
  name: string | null;
  avatar: number | null;
  showNaira: boolean;
}

function loadImg(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => resolve(null);
    im.src = src;
  });
}

function dunePath(ctx: CanvasRenderingContext2D, d: string, x: number, y: number, w: number, h: number, fill: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(w / 780, h / 200);
  ctx.fillStyle = fill;
  ctx.fill(new Path2D(d));
  ctx.restore();
}

export async function drawShareImage(y: WrappedYear, o: ShareOpts): Promise<Blob> {
  const W = 1080;
  const H = 1920;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  try {
    await Promise.all([document.fonts.load('800 100px Manrope'), document.fonts.load('700 40px Manrope')]);
  } catch {
    // falls back to the system font
  }
  const font = (w: number, s: number) => `${w} ${s}px Manrope, system-ui, sans-serif`;
  ctx.fillStyle = '#bcaef9';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#1c1434';
  ctx.font = font(800, 54);
  ctx.fillText('GoodCash', 90, 170);
  ctx.font = font(700, 48);
  ctx.textAlign = 'right';
  ctx.fillText('2026', W - 90, 170);
  ctx.textAlign = 'left';

  let top = 330;
  if (o.avatar !== null) {
    const im = await loadImg(avatarUrl(o.avatar));
    if (im) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(90 + 70, top + 70, 70, 0, Math.PI * 2);
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.clip();
      ctx.drawImage(im, 90, top, 140, 140);
      ctx.restore();
    }
  }
  if (o.name) {
    ctx.font = font(800, 56);
    ctx.fillText(`@${o.name}`, o.avatar !== null ? 260 : 90, top + 90);
  }
  top += 300;
  ctx.font = font(700, 60);
  ctx.fillText(`${y.cashOuts} ${y.cashOuts === 1 ? 'cash out' : 'cash outs'} in 2026.`, 90, top);
  if (o.showNaira && y.nairaComplete) ctx.fillText(`${naira(y.totalNaira)} to my bank.`, 90, top + 84);
  ctx.fillText('My style is', 90, top + (o.showNaira && y.nairaComplete ? 168 : 84));
  const word = STYLE_TEXT[y.style].name;
  let size = 260;
  ctx.font = font(800, size);
  while (ctx.measureText(word).width > W - 180 && size > 80) {
    size -= 10;
    ctx.font = font(800, size);
  }
  ctx.fillText(word, 84, top + (o.showNaira && y.nairaComplete ? 168 : 84) + size * 0.95);

  dunePath(ctx, DUNE_A, 0, H - 760, W, 300, '#9d82f0');
  ctx.fillStyle = '#9d82f0';
  ctx.fillRect(0, H - 470, W, 470);
  dunePath(ctx, DUNE_B, 0, H - 560, W, 260, '#8463e8');
  ctx.fillStyle = '#8463e8';
  ctx.fillRect(0, H - 310, W, 310);

  ctx.fillStyle = '#ffffff';
  ctx.font = font(800, 54);
  ctx.textAlign = 'center';
  ctx.fillText('goodcash.xyz', W / 2, H - 150);
  ctx.font = font(600, 40);
  ctx.fillText('Cash out G$ to your bank', W / 2, H - 90);

  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('no picture'))), 'image/png'));
}

export async function shareYear(y: WrappedYear, o: ShareOpts, mode: 'share' | 'save'): Promise<void> {
  const blob = await drawShareImage(y, o);
  const file = new File([blob], 'my-2026-with-goodcash.png', { type: 'image/png' });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (mode === 'share' && nav.canShare?.({ files: [file] })) {
    await nav.share({ files: [file], text: 'My 2026 with GoodCash. goodcash.xyz' });
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
