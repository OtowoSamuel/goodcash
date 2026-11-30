import React from 'react';

/**
 * Duotone icons from Phosphor Icons (https://phosphoricons.com, MIT licence, @phosphor-icons/core 2.1.1).
 * Each icon is a soft background shape (tinted) and a solid outline, drawn on a 256 grid.
 */
const ICONS = {
  house: [
    'M216,120v96H152V152H104v64H40V120a8,8,0,0,1,2.34-5.66l80-80a8,8,0,0,1,11.32,0l80,80A8,8,0,0,1,216,120Z',
    'M219.31,108.68l-80-80a16,16,0,0,0-22.62,0l-80,80A15.87,15.87,0,0,0,32,120v96a8,8,0,0,0,8,8h64a8,8,0,0,0,8-8V160h32v56a8,8,0,0,0,8,8h64a8,8,0,0,0,8-8V120A15.87,15.87,0,0,0,219.31,108.68ZM208,208H160V152a8,8,0,0,0-8-8H104a8,8,0,0,0-8,8v56H48V120l80-80,80,80Z',
  ],
  cashOut: [
    'M192,64V168L88,64Z',
    'M192,56H88a8,8,0,0,0-5.66,13.66L128.69,116,58.34,186.34a8,8,0,0,0,11.32,11.32L140,127.31l46.34,46.35A8,8,0,0,0,200,168V64A8,8,0,0,0,192,56Zm-8,92.69-38.34-38.34h0L107.31,72H184Z',
  ],
  history: [
    'M216,128a88,88,0,1,1-88-88A88,88,0,0,1,216,128Z',
    'M136,80v43.47l36.12,21.67a8,8,0,0,1-8.24,13.72l-40-24A8,8,0,0,1,120,128V80a8,8,0,0,1,16,0Zm-8-48A95.44,95.44,0,0,0,60.08,60.15C52.81,67.51,46.35,74.59,40,82V64a8,8,0,0,0-16,0v40a8,8,0,0,0,8,8H72a8,8,0,0,0,0-16H49c7.15-8.42,14.27-16.35,22.39-24.57a80,80,0,1,1,1.66,114.75,8,8,0,1,0-11,11.64A96,96,0,1,0,128,32Z',
  ],
} as const;

export type DuotoneIconName = keyof typeof ICONS;

interface DuotoneIconProps {
  name: DuotoneIconName;
  size?: number;
  className?: string;
}

/** Decorative icon in the current text colour; its background shape is a softer tint of the same colour. */
export const DuotoneIcon: React.FC<DuotoneIconProps> = ({ name, size = 22, className }) => {
  const [soft, solid] = ICONS[name];
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 256 256" aria-hidden="true" focusable="false">
      <path d={soft} fill="currentColor" opacity={0.28} />
      <path d={solid} fill="currentColor" />
    </svg>
  );
};

export default DuotoneIcon;
