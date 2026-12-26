/**
 * Share a picture the app drew (Wrapped, a cash out): the phone's share sheet when it can send files (WhatsApp Status
 * and the rest), otherwise the picture is saved. `save` always saves.
 */
export async function sharePicture(blob: Blob, fileName: string, text: string, mode: 'share' | 'save'): Promise<'shared' | 'saved'> {
  const file = new File([blob], fileName, { type: 'image/png' });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (mode === 'share' && nav.canShare?.({ files: [file] })) {
    await nav.share({ files: [file], text });
    return 'shared';
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'saved';
}

/** Manrope for a canvas; the system font if it can't load */
export async function canvasFonts(): Promise<void> {
  try {
    await Promise.all([document.fonts.load('800 100px Manrope'), document.fonts.load('700 40px Manrope'), document.fonts.load('600 40px Manrope')]);
  } catch {
    // falls back to the system font
  }
}

export const DUNE_A = 'M0 80 C80 30 150 20 195 50 S310 130 390 80 C470 30 540 20 585 50 S700 130 780 80 L780 200 L0 200 Z';
export const DUNE_B = 'M0 60 C65 40 130 30 195 45 S325 80 390 60 C455 40 520 30 585 45 S715 80 780 60 L780 200 L0 200 Z';

/** A dune path from the 780 x 200 board shape, drawn at x, y in a w x h box */
export function drawDune(ctx: CanvasRenderingContext2D, d: string, x: number, y: number, w: number, h: number, fill: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(w / 780, h / 200);
  ctx.fillStyle = fill;
  ctx.fill(new Path2D(d));
  ctx.restore();
}

/** The sand at the bottom of every GoodCash picture, with the site under it */
export function drawSandFooter(ctx: CanvasRenderingContext2D, W: number, H: number) {
  drawDune(ctx, DUNE_A, 0, H - 760, W, 300, '#9d82f0');
  ctx.fillStyle = '#9d82f0';
  ctx.fillRect(0, H - 470, W, 470);
  drawDune(ctx, DUNE_B, 0, H - 560, W, 260, '#8463e8');
  ctx.fillStyle = '#8463e8';
  ctx.fillRect(0, H - 310, W, 310);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.font = '800 54px Manrope, system-ui, sans-serif';
  ctx.fillText('goodcash.xyz', W / 2, H - 150);
  ctx.font = '600 40px Manrope, system-ui, sans-serif';
  ctx.fillText('Cash out G$ to your bank', W / 2, H - 90);
  ctx.textAlign = 'left';
}

export function canvasToPng(c: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('no picture'))), 'image/png'));
}
