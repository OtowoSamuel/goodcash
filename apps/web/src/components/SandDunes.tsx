import React from 'react';

/**
 * The purple sand behind the Home balance: two dune layers that drift and gently breathe, a few soft breeze wisps
 * that come in from the left, and a small dust devil. Decoration only (hidden from screen readers), and all of it
 * stands still when the phone asks for reduced motion (see .gc-sand rules in styles.css).
 */

const DUNE_A = 'M0 80 C80 30 150 20 195 50 S310 130 390 80 C470 30 540 20 585 50 S700 130 780 80 L780 200 L0 200 Z';
const DUNE_B = 'M0 60 C65 40 130 30 195 45 S325 80 390 60 C455 40 520 30 585 45 S715 80 780 60 L780 200 L0 200 Z';

/** Breeze paths, all starting off the left edge; some end in a small curl like a hand-drawn wind mark. */
const WISPS: { d: string; dash: number; opacity: number; duration: number; delay: number }[] = [
  { d: 'M-20 70 C30 56 66 70 110 56 S178 34 220 42 C250 48 268 34 262 24 C256 16 244 22 248 32', dash: 36, opacity: 0.55, duration: 11, delay: -2 },
  { d: 'M-20 94 C34 80 74 92 120 76 S190 58 236 64 S312 50 350 42 S400 34 420 32', dash: 34, opacity: 0.45, duration: 13, delay: -8 },
  { d: 'M-20 66 C30 52 66 66 110 52 S178 30 220 38 S300 28 340 16 S396 6 420 4', dash: 32, opacity: 0.5, duration: 12, delay: -5 },
  { d: 'M-20 86 C30 76 76 84 120 72 C150 62 176 72 206 58 S258 40 290 44 S350 32 372 28 S404 22 412 21', dash: 36, opacity: 0.55, duration: 10, delay: -1 },
];

/** Dust devil: rings of grains that sway side to side. Its base sits below the front dune's lowest crest (see the
 *  .gc-sand__devil bottoms in styles.css), so it always rises out of the sand and never floats over a dip.
 *  Narrow and dense at the ground, wider and lighter towards the top, with a slight lean. */
const DEVIL = Array.from({ length: 10 }, (_, ring) => {
  const count = ring < 3 ? 6 : 4;
  const speed = 0.45 + ring * 0.07;
  return {
    bottom: ring * 10,
    width: Math.round(6 + ring * 5.5),
    lean: ring * 0.5,
    speed,
    dots: Array.from({ length: count }, (_, i) => ({ delay: -(i / count) * speed * 2, size: (ring + i) % 2 ? 2 : 3 })),
  };
});

export const SandDunes: React.FC = () => (
  <div className="gc-sand__art" aria-hidden="true">
    <div className="gc-sand__breathe gc-sand__breathe--slow">
      <svg className="gc-sand__dune gc-sand__dune--back" viewBox="0 0 780 200" preserveAspectRatio="none">
        <path d={DUNE_A} fill="#9d82f0" />
      </svg>
    </div>
    <div className="gc-sand__devil">
      {DEVIL.map((ring) => (
        <div key={ring.bottom} className="gc-sand__ring" style={{ bottom: ring.bottom, width: ring.width, marginLeft: -ring.width / 2 + ring.lean }}>
          {ring.dots.map((dot, i) => (
            <span
              key={i}
              className="gc-sand__grain"
              style={{ width: dot.size, height: dot.size, animationDuration: `${ring.speed}s`, animationDelay: `${dot.delay}s` }}
            />
          ))}
        </div>
      ))}
    </div>
    <div className="gc-sand__breathe gc-sand__breathe--fast">
      <svg className="gc-sand__dune gc-sand__dune--front" viewBox="0 0 780 200" preserveAspectRatio="none">
        <path d={DUNE_B} fill="#8463e8" />
      </svg>
    </div>
    <svg className="gc-sand__wind" viewBox="0 0 400 110" preserveAspectRatio="none">
      {WISPS.map((w) => (
        <path
          key={w.d}
          className="gc-sand__wisp"
          d={w.d}
          pathLength={100}
          fill="none"
          stroke="#ffffff"
          strokeOpacity={w.opacity}
          strokeWidth={1}
          strokeLinecap="round"
          strokeDasharray={`${w.dash} 200`}
          vectorEffect="non-scaling-stroke"
          style={{ animationDuration: `${w.duration}s`, animationDelay: `${w.delay}s` }}
        />
      ))}
    </svg>
  </div>
);

export default SandDunes;
