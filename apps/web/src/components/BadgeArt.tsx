import React from 'react';
import type { MilestoneId } from '../lib/milestones';

/**
 * The badges (style A, chosen 2 Jan 2027): each has its own shape, colour and icon. Flat colour only.
 * Icons are the filled ones from Remix Icon, the app's one icon set (see Icon.tsx).
 */
const ART: Record<MilestoneId, { main: string; dark: string; tag?: string; icon: string }> = {
  first: { main: '#7145d2', dark: '#5b39a9', icon: 'M2 20H22V22H2V20ZM4 12H6V19H4V12ZM9 12H11V19H9V12ZM13 12H15V19H13V12ZM18 12H20V19H18V12ZM2 7L12 2L22 7V11H2V7ZM12 8C12.5523 8 13 7.55228 13 7C13 6.44772 12.5523 6 12 6C11.4477 6 11 6.44772 11 7C11 7.55228 11.4477 8 12 8Z' },
  five: { main: '#2f7fe0', dark: '#1d5cb0', tag: '5', icon: 'M14.0049 2.00281C18.4232 2.00281 22.0049 5.58453 22.0049 10.0028C22.0049 13.2474 20.0733 16.0409 17.2973 17.296C16.0422 20.0718 13.249 22.0028 10.0049 22.0028C5.5866 22.0028 2.00488 18.4211 2.00488 14.0028C2.00488 10.7587 3.9359 7.96554 6.71122 6.71012C7.96681 3.93438 10.7603 2.00281 14.0049 2.00281ZM11.0049 9.00281H9.00488V10.0028C7.62417 10.0028 6.50488 11.1221 6.50488 12.5028C6.50488 13.8283 7.53642 14.9128 8.84051 14.9975L9.00488 15.0028H11.0049L11.0948 15.0109C11.328 15.0532 11.5049 15.2573 11.5049 15.5028C11.5049 15.7483 11.328 15.9524 11.0948 15.9948L11.0049 16.0028H7.00488V18.0028H9.00488V19.0028H11.0049V18.0028C12.3856 18.0028 13.5049 16.8835 13.5049 15.5028C13.5049 14.1773 12.4733 13.0928 11.1693 13.0081L11.0049 13.0028H9.00488L8.91501 12.9948C8.68176 12.9524 8.50488 12.7483 8.50488 12.5028C8.50488 12.2573 8.68176 12.0532 8.91501 12.0109L9.00488 12.0028H13.0049V10.0028H11.0049V9.00281ZM14.0049 4.00281C12.2214 4.00281 10.6196 4.78097 9.52064 6.01629C9.68133 6.00764 9.84254 6.00281 10.0049 6.00281C14.4232 6.00281 18.0049 9.58453 18.0049 14.0028C18.0049 14.1655 18 14.327 17.9905 14.4873C19.2265 13.3885 20.0049 11.7866 20.0049 10.0028C20.0049 6.6891 17.3186 4.00281 14.0049 4.00281Z' },
  ten: { main: '#f0a81c', dark: '#b87506', tag: '10', icon: 'M13.0049 16.9409V19.0027H18.0049V21.0027H6.00488V19.0027H11.0049V16.9409C7.05857 16.4488 4.00488 13.0824 4.00488 9.00275V3.00275H20.0049V9.00275C20.0049 13.0824 16.9512 16.4488 13.0049 16.9409ZM1.00488 5.00275H3.00488V9.00275H1.00488V5.00275ZM21.0049 5.00275H23.0049V9.00275H21.0049V5.00275Z' },
  twentyFive: { main: '#e2568f', dark: '#ad2f64', tag: '25', icon: 'M2.80577 5.20006L7.00505 7.99958L11.1913 2.13881C11.5123 1.6894 12.1369 1.58531 12.5863 1.90631C12.6761 1.97045 12.7546 2.04901 12.8188 2.13881L17.0051 7.99958L21.2043 5.20006C21.6639 4.89371 22.2847 5.01788 22.5911 5.47741C22.7228 5.67503 22.7799 5.91308 22.7522 6.14895L21.109 20.1164C21.0497 20.62 20.6229 20.9996 20.1158 20.9996H3.8943C3.38722 20.9996 2.9604 20.62 2.90115 20.1164L1.25792 6.14895C1.19339 5.60045 1.58573 5.10349 2.13423 5.03896C2.37011 5.01121 2.60816 5.06832 2.80577 5.20006ZM12.0051 14.9996C13.1096 14.9996 14.0051 14.1042 14.0051 12.9996C14.0051 11.895 13.1096 10.9996 12.0051 10.9996C10.9005 10.9996 10.0051 11.895 10.0051 12.9996C10.0051 14.1042 10.9005 14.9996 12.0051 14.9996Z' },
  firstSend: { main: '#14a06f', dark: '#0b6b3f', icon: 'M3 12.9999H9V10.9999H3V1.84558C3 1.56944 3.22386 1.34558 3.5 1.34558C3.58425 1.34558 3.66714 1.36687 3.74096 1.40747L22.2034 11.5618C22.4454 11.6949 22.5337 11.9989 22.4006 12.2409C22.3549 12.324 22.2865 12.3924 22.2034 12.4381L3.74096 22.5924C3.499 22.7255 3.19497 22.6372 3.06189 22.3953C3.02129 22.3214 3 22.2386 3 22.1543V12.9999Z' },
  threeMonths: { main: '#f0703a', dark: '#b54716', tag: '3', icon: 'M9 1V3H15V1H17V3H21C21.5523 3 22 3.44772 22 4V20C22 20.5523 21.5523 21 21 21H3C2.44772 21 2 20.5523 2 20V4C2 3.44772 2.44772 3 3 3H7V1H9ZM20 8H4V19H20V8ZM15.0355 10.136L16.4497 11.5503L11.5 16.5L7.96447 12.9645L9.37868 11.5503L11.5 13.6716L15.0355 10.136Z' },
  firstTopUp: { main: '#12a3b4', dark: '#0a7280', icon: 'M22.0049 5.99979H15.0049C11.6912 5.99979 9.00488 8.68608 9.00488 11.9998C9.00488 15.3135 11.6912 17.9998 15.0049 17.9998H22.0049V19.9998C22.0049 20.5521 21.5572 20.9998 21.0049 20.9998H3.00488C2.4526 20.9998 2.00488 20.5521 2.00488 19.9998V3.99979C2.00488 3.4475 2.4526 2.99979 3.00488 2.99979H21.0049C21.5572 2.99979 22.0049 3.4475 22.0049 3.99979V5.99979ZM15.0049 7.99979H23.0049V15.9998H15.0049C12.7957 15.9998 11.0049 14.2089 11.0049 11.9998C11.0049 9.79065 12.7957 7.99979 15.0049 7.99979ZM15.0049 10.9998V12.9998H18.0049V10.9998H15.0049Z' },
};

export const badgeColour = (id: MilestoneId): string => ART[id].main;

const ngon = (n: number, r: number): string =>
  Array.from({ length: n }, (_, i) => {
    const a = ((i * 360) / n - 90) * (Math.PI / 180);
    return `${(50 + r * Math.cos(a)).toFixed(2)},${(50 + r * Math.sin(a)).toFixed(2)}`;
  }).join(' ');

const wavy = (n: number, r: number, depth: number): string => {
  let d = '';
  for (let i = 0; i < 180; i++) {
    const t = (i / 180) * 2 * Math.PI;
    const q = r + depth * Math.cos(n * t);
    d += `${i ? 'L' : 'M'}${(50 + q * Math.sin(t)).toFixed(2)} ${(50 - q * Math.cos(t)).toFixed(2)}`;
  }
  return `${d}Z`;
};

const HEX = ngon(6, 39);
const DIAMOND = ngon(4, 43);
const SEAL = wavy(10, 43, 2.6);
const FLOWER = wavy(6, 41, 5);
const SHIELD = 'M50 7C60 14 73 18 86 18V48C86 70 70 85 50 94C30 85 14 70 14 48V18C27 18 40 14 50 7Z';

const Shape: React.FC<{ id: MilestoneId; k: number; fill: string; opacity?: number }> = ({ id, k, fill, opacity }) => {
  const round = (strokeWidth: number) => ({ fill, stroke: fill, strokeWidth, strokeLinejoin: 'round' as const });
  return (
    <g opacity={opacity} transform={`translate(50 50) scale(${k}) translate(-50 -50)`}>
      {id === 'first' && <circle cx="50" cy="50" r="44" fill={fill} />}
      {id === 'five' && <polygon points={HEX} {...round(12)} />}
      {id === 'ten' && <path d={SEAL} fill={fill} />}
      {id === 'twentyFive' && <path d={SHIELD} {...round(5)} />}
      {id === 'firstSend' && <polygon points={DIAMOND} {...round(18)} />}
      {id === 'threeMonths' && <path d={FLOWER} fill={fill} />}
      {id === 'firstTopUp' && <rect x="9" y="9" width="82" height="82" rx="24" fill={fill} />}
    </g>
  );
};

const Glyph: React.FC<{ id: MilestoneId; size: number; fill: string; cy?: number }> = ({ id, size, fill, cy = 50 }) => (
  <path transform={`translate(${50 - size / 2} ${cy - size / 2}) scale(${size / 24})`} d={ART[id].icon} fill={fill} />
);

const RING = 2 * Math.PI * 47;

/** One badge: in full colour once reached, grey inside a progress ring until then. Decorative, the words sit beside it. */
export const BadgeArt: React.FC<{ id: MilestoneId; done: boolean; progress: number; className?: string }> = ({ id, done, progress, className }) => {
  const a = ART[id];
  return (
    <svg className={className} viewBox="0 0 100 100" aria-hidden="true" focusable="false" data-badge={id} data-done={done}>
      {done ? (
        <>
          <Shape id={id} k={1} fill={a.dark} />
          <g transform="translate(0 -2.5)">
            <Shape id={id} k={0.97} fill={a.main} />
            <Shape id={id} k={0.76} fill={a.dark} opacity={0.28} />
          </g>
          <Glyph id={id} size={40} fill="#fff" cy={a.tag ? 44 : 47.5} />
          {a.tag && (
            <>
              <rect x={a.tag.length > 1 ? 33 : 37} y="76" width={a.tag.length > 1 ? 34 : 26} height="23" rx="11.5" fill={a.dark} stroke="#fff" strokeWidth="4" paintOrder="stroke" />
              <text x="50" y="92.6" textAnchor="middle" fontFamily="Manrope, sans-serif" fontWeight="800" fontSize="16" fill="#fff">{a.tag}</text>
            </>
          )}
        </>
      ) : (
        <>
          <circle cx="50" cy="50" r="47" fill="none" stroke="#e0daf6" strokeWidth="5.5" />
          {progress > 0 && (
            <circle cx="50" cy="50" r="47" fill="none" stroke={a.main} strokeWidth="5.5" strokeLinecap="round" strokeDasharray={`${RING * Math.min(1, progress)} ${RING}`} transform="rotate(-90 50 50)" />
          )}
          <Shape id={id} k={0.76} fill="#f0edfb" />
          <Glyph id={id} size={32} fill="#a79fc4" />
        </>
      )}
    </svg>
  );
};
