import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { OpeningWallet } from './OpeningWallet';

describe('Opening your wallet', () => {
  it('phone: shows the saved address and the status, never Connect wallet or 0 G$', () => {
    render(<OpeningWallet variant="phone" address="0xa62360bAB747baCc8B92F62CA1Af16b0B8799D40" />);
    expect(screen.getByText('0xa623…9D40')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Opening your wallet…');
    expect(screen.queryByText(/Connect wallet/i)).toBeNull();
    expect(screen.queryByText(/0 G\$/)).toBeNull();
  });

  it('laptop: keeps Home\'s layout with the status in the balance card', () => {
    render(<OpeningWallet variant="desk" address={null} />);
    expect(screen.getByRole('status')).toHaveTextContent('Opening your wallet…');
    expect(screen.getByText('Learn about GoodCash')).toBeInTheDocument();
  });
});
