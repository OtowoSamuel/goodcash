import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { WelcomeScreen } from './WelcomeScreen';

describe('Welcome with GoodWallet', () => {
  for (const variant of ['phone', 'desk'] as const) {
    it(`${variant}: GoodWallet first, then other wallet apps, then email; each button does its own thing`, () => {
      const onGoodWallet = vi.fn();
      const onWalletApp = vi.fn();
      const onEmail = vi.fn();
      render(<WelcomeScreen variant={variant} onGoodWallet={onGoodWallet} onWalletApp={onWalletApp} onEmail={onEmail} />);
      const names = screen.getAllByRole('button').map((b) => b.textContent);
      expect(names).toEqual(['Use GoodWallet', 'Use my wallet app', 'Sign in with email or passkey']);
      fireEvent.click(screen.getByRole('button', { name: 'Use GoodWallet' }));
      fireEvent.click(screen.getByRole('button', { name: 'Use my wallet app' }));
      fireEvent.click(screen.getByRole('button', { name: 'Sign in with email or passkey' }));
      expect([onGoodWallet.mock.calls.length, onWalletApp.mock.calls.length, onEmail.mock.calls.length]).toEqual([1, 1, 1]);
    });
  }

  it('without GoodWallet (wallet apps not set up) it keeps the two buttons', () => {
    render(<WelcomeScreen variant="phone" onWalletApp={() => {}} onEmail={() => {}} />);
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Use my wallet app', 'Sign in with email or passkey']);
  });
});
