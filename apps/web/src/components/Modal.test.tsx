import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { Modal } from './Modal';

describe('Modal frame', () => {
  it('uses the Purple sand frame: tinted backdrop, white card, a heading and a round close button', () => {
    render(<Modal label="Example" title="Example" onClose={() => {}}>body</Modal>);
    const overlay = screen.getByRole('dialog');
    expect(overlay.className).toMatch(/gc-modal-backdrop/);
    expect(overlay.querySelector('.gc-modal.gc-modal--md')).not.toBeNull();
    expect(screen.getByRole('heading', { name: 'Example' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close' }).querySelector('svg')).not.toBeNull();
  });

  it('long pop-ups can be wider', () => {
    render(<Modal label="Long" title="Long" size="lg" onClose={() => {}}>body</Modal>);
    expect(screen.getByRole('dialog').querySelector('.gc-modal--lg')).not.toBeNull();
  });

  it('keeps the title and the footer buttons in view, and closes from ✕, backdrop and Escape', () => {
    const onClose = vi.fn();
    render(<Modal label="Example" title="Example" onClose={onClose} footer={<button>Save</button>}>body</Modal>);
    expect(screen.getByText('Example')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.click(screen.getByRole('dialog'));
    expect(onClose).toHaveBeenCalledTimes(3);
    // clicking inside the panel must not close it
    fireEvent.click(screen.getByText('body'));
    expect(onClose).toHaveBeenCalledTimes(3);
  });
});
