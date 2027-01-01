import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App, PENDING_PAYOUT_KEY } from './App';
import { CashOutCard } from './components/CashOutCard';
import { ReadinessCard } from './components/ReadinessCard';
import { getCashoutRate } from './lib/rate';
import * as routerModule from './lib/router';
import * as offRampModule from './lib/useOffRamp';

// Setup resilient mock localStorage
const createStorageMock = () => {
  let store: Record<string, string> = {};
  return {
    getItem: (key: string) => store[key] ?? null,
    setItem: (key: string, value: string) => {
      store[key] = String(value);
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => {
      store = {};
    },
    keys: () => Object.keys(store),
    dump: () => ({ ...store }),
  };
};

const storageMock = createStorageMock();
Object.defineProperty(window, 'localStorage', {
  value: storageMock,
  writable: true,
});
Object.defineProperty(globalThis, 'localStorage', {
  value: storageMock,
  writable: true,
});

const BANK_NAME = 'Zenith Bank';
const BANK_CODE = 'ZENITHB0001';

async function selectBank() {
  await pickBank('Bank', BANK_NAME);
}

/** Choose a bank in our own bank picker (it replaced the phone's dropdown). */
async function pickBank(label: string | RegExp, bankName: string) {
  const btn = await waitFor(() => {
    const b = screen.getByLabelText(label);
    expect(b).not.toBeDisabled();
    expect(b.textContent).not.toMatch(/Loading banks/);
    return b;
  });
  fireEvent.click(btn);
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(bankName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }));
}


function mockPaycrestBanking(accountName: string | Promise<string>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/institutions/')) {
      return {
        ok: true,
        json: async () => ({
          institutions: [
            { name: BANK_NAME, code: BANK_CODE, type: 'bank' },
            { name: 'Access Bank', code: 'ABNGNGLA', type: 'bank' },
          ],
        }),
      };
    }
    if (url.includes('/verify-account')) {
      return {
        ok: true,
        json: async () => ({ accountName: await accountName }),
      };
    }
    return {
      ok: true,
      json: async () => ({ data: { sell: { rate: 1500 } } }),
    };
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('Step 1 home validation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders the simplified home screen without the legacy hero content', () => {
    storageMock.clear();
    render(<App />);

    expect(screen.getAllByText(/your balance/i)[0]).toBeInTheDocument();
    expect(screen.getAllByText(/more to cash out|to go/i)[0]).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Help/ }).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(/Cash out your GoodDollar/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/New\b/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/dune\.com/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/pseudonymous personal data/i)).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /privacy/i }).length).toBeGreaterThanOrEqual(1);

    // Below minimum: main button should be disabled cash out
    const primaryAction = screen.getAllByRole('button', { name: /Cash out from/i })[0];
    expect(primaryAction).toBeInTheDocument();
    expect(primaryAction).toBeDisabled();
  });

  it('keeps the shared rate consistent across Home and Cash Out for the same G$ amount', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ data: { sell: { rate: 1500 } } }),
      })
    );

    const amount = 1000;
    const rate = getCashoutRate(amount, 123.48, 1500);

    render(
      <>
        <ReadinessCard
          balanceG={amount}
          dailyClaimG={123.48}
          onCashOutClick={() => undefined}
          language="en"
          ngnPerUsdt={1500}
        />
        <CashOutCard balanceG={amount} onInitiateCashOut={() => undefined} language="en" ngnPerUsdt={1500} />
      </>
    );

    // Check that both components show the Naira value
    const nairaValue = `₦${Math.round(rate.netNaira).toLocaleString()}`;
    expect(document.body.textContent).toContain(nairaValue);
  });
});

describe('Step 2b shell and i18n', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders exactly three nav items: Home, Cash out, History', () => {
    storageMock.clear();
    render(<App />);

    // Desktop nav
    const desktopNav = screen.getByLabelText('Main Navigation Desktop');
    const desktopItems = desktopNav.querySelectorAll('button');
    expect(desktopItems).toHaveLength(3);
    expect(desktopItems[0]).toHaveTextContent('Home');
    expect(desktopItems[1]).toHaveTextContent('Cash out');
    expect(desktopItems[2]).toHaveTextContent('History');

    // Mobile nav also has exactly 3 items
    const mobileNav = screen.getByLabelText('Main Navigation Mobile');
    expect(mobileNav.querySelectorAll('button')).toHaveLength(3);
  });

  it('keeps the safety message in the Help sheet, in one pop-up, instead of a banner', () => {
    storageMock.clear();
    render(<App />);

    expect(screen.queryByText(/Never share your secret words or PIN/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: /^Help/ })[0]);
    fireEvent.click(within(screen.getByRole('dialog', { name: /^Help$/ })).getByRole('button', { name: /stay safe/i }));
    expect(screen.getByRole('dialog', { name: /stay safe/i })).toBeInTheDocument();
    expect(screen.getByText(/Never share your secret words or PIN/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /got it/i }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('renders no "licensed", "0.1129" or "18s" on any tab; privacy is a single link', () => {
    storageMock.clear();
    render(<App />);

    // Home tab
    expect(screen.queryByText(/licensed/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/0\.1129/)).not.toBeInTheDocument();
    expect(screen.queryByText(/18s/)).not.toBeInTheDocument();

    // Cash out tab
    fireEvent.click(screen.getAllByRole('button', { name: /Cash Out/i })[0]);
    expect(screen.queryByText(/licensed/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/0\.1129/)).not.toBeInTheDocument();
    expect(screen.queryByText(/18s/)).not.toBeInTheDocument();

    // History tab
    fireEvent.click(screen.getAllByRole('button', { name: /History/i })[0]);
    expect(screen.queryByText(/licensed/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/0\.1129/)).not.toBeInTheDocument();
    expect(screen.queryByText(/18s/)).not.toBeInTheDocument();

    // The privacy page is one link, not a second pop-up note
    expect(screen.queryByRole('button', { name: /^privacy$/i })).not.toBeInTheDocument();
  });
});

describe('localStorage security — render <App /> and drive cash-out', () => {
  const STORAGE_KEY = 'goodcash_active_tracker';
  const TYPED_ACCOUNT = '9876543210';
  const TYPED_HOLDER = 'ADA LOVELACE';

  beforeEach(() => {
    storageMock.clear();
    storageMock.setItem('goodcash_balance_g', '6000');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ data: { sell: { rate: 1500 } } }),
      })
    );
    mockPaycrestBanking(TYPED_HOLDER);
  });

  afterEach(() => {
    storageMock.clear();
    vi.restoreAllMocks();
  });

  it('types bank details, completes cash-out, and never stores them in any localStorage key', async () => {
    const swapSpy = vi.spyOn(routerModule, 'executeRouterSwap').mockResolvedValue({
      txHash: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      usdtReceived: 0.55,
      amountG: 5000,
    });

    const createOrderSpy = vi.spyOn(offRampModule, 'createPaycrestOrder').mockResolvedValue({
      orderId: 'ord-app-drive-test-123',
      receiveAddress: '0x9999999999999999999999999999999999999999',
      amountToSend: '0.550000',
      currency: 'USDT',
      network: 'CELO',
      validUntil: new Date(Date.now() + 900000).toISOString(),
      status: 'initiated',
      senderFee: '0',
      transactionFee: '0',
    });

    render(<App />);

    // 1. Navigate to Cash Out tab
    const cashOutNavButtons = screen.getAllByRole('button', { name: /Cash Out/i });
    fireEvent.click(cashOutNavButtons[0]);

    // 2. Enter the amount
    const amountInput = screen.getByPlaceholderText('0');
    fireEvent.change(amountInput, { target: { value: '6000' } });

    // 3. Type the bank details (the bank field is a select; the other two are text inputs)
    await selectBank();
    fireEvent.change(screen.getByPlaceholderText('10-digit account number'), { target: { value: TYPED_ACCOUNT } });

    // Paycrest resolves the account name; the user confirms it.
    expect(await screen.findByText(TYPED_HOLDER)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /this is my own account/i }));

    // 4. Review and confirm
    const reviewBtn = await screen.findByRole('button', { name: /^Review$/i });
    await waitFor(() => {
      expect(reviewBtn).toBeEnabled();
    });
    fireEvent.click(reviewBtn);

    const confirmBtn = await screen.findByRole('button', { name: /^Confirm in wallet$/i });
    fireEvent.click(confirmBtn);

    // 5. Complete the swap and order creation
    await waitFor(() => {
      expect(swapSpy).toHaveBeenCalledTimes(1);
      expect(createOrderSpy).toHaveBeenCalledTimes(1);
    });
    expect(createOrderSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        amountUsdt: '0.530000',
        swapTxHash: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        refundAddress: '0xDeaDbeefdEAdbeefdEadbEEFdeadbeEFdEaDbeeF',
        recipient: expect.objectContaining({
          institution: BANK_CODE,
          accountIdentifier: TYPED_ACCOUNT,
          accountName: TYPED_HOLDER,
        }),
      })
    );

    // 6. Tracker opened with the created order; only orderId + txHash are persisted
    // The Review pop-up closes by itself and the Paying page takes over (no extra result pop-up)
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Cash out' })).toBeNull());
    await waitFor(() => {
      expect(screen.getByText(/Payment sent/i)).toBeInTheDocument();
    });

    const rawStored = storageMock.getItem(STORAGE_KEY);
    expect(rawStored).toBeTruthy();
    const parsed = JSON.parse(rawStored!);
    expect(parsed.orderId).toBe('ord-app-drive-test-123');
    expect(parsed.txHash).toBe('0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');

    // 7. Strict security check across every localStorage key
    const allStorage = storageMock
      .keys()
      .map((key) => `${key}=${storageMock.getItem(key)}`)
      .join('\n');

    for (const secret of [BANK_NAME, BANK_CODE, TYPED_ACCOUNT, TYPED_HOLDER]) {
      expect(allStorage).not.toContain(secret);
    }
    expect(allStorage).not.toContain('accountNumber');
    expect(allStorage).not.toContain('bankName');
    expect(allStorage).not.toContain('accountHolderName');
  });
  it('keeps Review cash out disabled until Paycrest returns the name and the user confirms it', async () => {
    let resolveName: (name: string) => void = () => {};
    mockPaycrestBanking(
      new Promise<string>((resolve) => {
        resolveName = resolve;
      })
    );

    render(<App />);
    fireEvent.click(screen.getAllByRole('button', { name: /Cash Out/i })[0]);
    fireEvent.change(screen.getByPlaceholderText('0'), { target: { value: '6000' } });
    await selectBank();
    fireEvent.change(screen.getByPlaceholderText('10-digit account number'), { target: { value: TYPED_ACCOUNT } });

    const reviewBtn = screen.getByRole('button', { name: /^Review$/i });
    expect(reviewBtn).toBeDisabled();

    resolveName('ADA LOVELACE');
    expect(await screen.findByText('ADA LOVELACE')).toBeInTheDocument();
    expect(reviewBtn).toBeDisabled();

    fireEvent.click(screen.getByRole('checkbox', { name: /this is my own account/i }));
    await waitFor(() => expect(reviewBtn).toBeEnabled());
  });
});

describe('pending payout survives reload', () => {
  const TX_HASH = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
  const TYPED_ACCOUNT = '0123456789';
  const TYPED_HOLDER = 'GRACE HOPPER';

  beforeEach(() => {
    storageMock.clear();
    storageMock.setItem('goodcash_balance_g', '6000');
    // Simulate a confirmed swap that was persisted before the browser reloaded.
    storageMock.setItem(
      PENDING_PAYOUT_KEY,
      JSON.stringify({ txHash: TX_HASH, usdtReceived: 0.57 })
    );
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ data: { sell: { rate: 1500 } } }),
      })
    );
    mockPaycrestBanking(TYPED_HOLDER);
  });

  afterEach(() => {
    storageMock.clear();
    vi.restoreAllMocks();
  });

  it('shows "Finish your payout" on reload, accepts re-entered bank details, and clears the record', async () => {
    const swapSpy = vi.spyOn(routerModule, 'executeRouterSwap');
    const createOrderSpy = vi.spyOn(offRampModule, 'createPaycrestOrder').mockResolvedValue({
      orderId: 'ord-after-reload-789',
      receiveAddress: '0x7777777777777777777777777777777777777777',
      amountToSend: '0.570000',
      currency: 'USDT',
      network: 'CELO',
      validUntil: new Date(Date.now() + 900000).toISOString(),
      status: 'initiated',
      senderFee: '0',
      transactionFee: '0',
    });

    render(<App />);

    expect(await screen.findByRole('heading', { name: /Finish your payout/i })).toBeInTheDocument();
    expect(screen.getAllByText(/\$0\.57/).length).toBeGreaterThan(0);

    // Bank details must be re-entered; nothing is pre-filled from storage.
    await selectBank();
    fireEvent.change(screen.getByLabelText('Account number'), { target: { value: TYPED_ACCOUNT } });
    expect(await screen.findByText(TYPED_HOLDER)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /confirm this is my account name/i }));

    fireEvent.click(screen.getByRole('button', { name: /^Try the payout again$/i }));

    await waitFor(() => {
      expect(createOrderSpy).toHaveBeenCalledTimes(1);
    });
    expect(createOrderSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        amountUsdt: '0.550000',
        swapTxHash: TX_HASH,
        refundAddress: '0xDeaDbeefdEAdbeefdEadbEEFdeadbeEFdEaDbeeF',
        recipient: expect.objectContaining({
          institution: BANK_CODE,
          accountIdentifier: TYPED_ACCOUNT,
          accountName: TYPED_HOLDER,
        }),
      })
    );

    // The swap is never repeated after reload.
    expect(swapSpy).not.toHaveBeenCalled();
    // The record is cleared when the order is created.
    expect(storageMock.getItem(PENDING_PAYOUT_KEY)).toBeNull();

    await waitFor(() => {
      expect(screen.getByText(/Payment sent/i)).toBeInTheDocument();
    });

    const allStorage = storageMock
      .keys()
      .map((key) => `${key}=${storageMock.getItem(key)}`)
      .join('\n');
    for (const secret of [BANK_NAME, BANK_CODE, TYPED_ACCOUNT, TYPED_HOLDER]) {
      expect(allStorage).not.toContain(secret);
    }
  });

  it('uses the connected wallet address as the Paycrest refund address', async () => {
    const USER_WALLET = '0x1234567890abcdef1234567890abcdef12345678';
    const createOrderSpy = vi.spyOn(offRampModule, 'createPaycrestOrder').mockResolvedValue({
      orderId: 'ord-refund-wallet-123',
      receiveAddress: '0x7777777777777777777777777777777777777777',
      amountToSend: '0.560000',
      currency: 'USDT',
      network: 'CELO',
      validUntil: new Date(Date.now() + 900000).toISOString(),
      status: 'initiated',
      senderFee: '0',
      transactionFee: '0',
    });

    render(<App walletAddress={USER_WALLET} />);

    expect(await screen.findByRole('heading', { name: /Finish your payout/i })).toBeInTheDocument();
    await selectBank();
    fireEvent.change(screen.getByLabelText('Account number'), { target: { value: TYPED_ACCOUNT } });
    expect(await screen.findByText(TYPED_HOLDER)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /confirm this is my account name/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Try the payout again$/i }));

    await waitFor(() => expect(createOrderSpy).toHaveBeenCalledTimes(1));
    expect(createOrderSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        refundAddress: USER_WALLET,
        swapTxHash: TX_HASH,
        amountUsdt: '0.550000',
      })
    );
  });
});

describe('Swap succeeded but order creation failed — retry payout flow', () => {
  beforeEach(() => {
    storageMock.clear();
    storageMock.setItem('goodcash_balance_g', '6000');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ data: { sell: { rate: 1500 } } }),
      })
    );
    mockPaycrestBanking('JANE DOE');
  });

  afterEach(() => {
    storageMock.clear();
    vi.restoreAllMocks();
  });

  it('displays error, shows Retry payout button, and reuses confirmed swap without swapping twice', async () => {
    const swapSpy = vi.spyOn(routerModule, 'executeRouterSwap').mockResolvedValue({
      txHash: '0xbeefcafe1234567890beefcafe1234567890beefcafe1234567890beefcafe',
      usdtReceived: 0.55,
      amountG: 5000,
    });

    // First attempt fails; second attempt (retry) succeeds
    const createOrderSpy = vi.spyOn(offRampModule, 'createPaycrestOrder')
      .mockRejectedValueOnce(new Error('Paycrest 502 Bad Gateway'))
      .mockResolvedValueOnce({
        orderId: 'ord-retry-success-456',
        receiveAddress: '0x8888888888888888888888888888888888888888',
        amountToSend: '0.550000',
        currency: 'USDT',
        network: 'CELO',
        validUntil: new Date(Date.now() + 900000).toISOString(),
        status: 'initiated',
        senderFee: '0',
        transactionFee: '0',
      });

    render(<App />);

    // 1. Navigate to Cash Out tab
    const cashOutNavButtons = screen.getAllByRole('button', { name: /Cash Out/i });
    fireEvent.click(cashOutNavButtons[0]);

    // 2. Input 5000 G$ to satisfy the minimum payout requirement
    const amountInput = screen.getByPlaceholderText('0');
    fireEvent.change(amountInput, { target: { value: '6000' } });

    // 2b. Enter bank details
    await selectBank();
    fireEvent.change(screen.getByPlaceholderText('10-digit account number'), { target: { value: '1234567890' } });
    expect(await screen.findByText('JANE DOE')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /this is my own account/i }));

    // 3. Click Review cash out
    const reviewBtn = await screen.findByRole('button', { name: /^Review$/i });
    await waitFor(() => {
      expect(reviewBtn).toBeEnabled();
    });
    fireEvent.click(reviewBtn);

    // 4. In ConfirmModal, click Confirm
    const confirmBtn = await screen.findByRole('button', { name: /^Confirm in wallet$/i });
    fireEvent.click(confirmBtn);

    // 5. Wait for error to display
    await waitFor(() => {
      expect(swapSpy).toHaveBeenCalledTimes(1);
      expect(createOrderSpy).toHaveBeenCalledTimes(1);
    });

    // User sees the error message indicating swap was confirmed but payout failed
    expect(
      await screen.findByText(/Your bank wasn't paid yet\. Your money is safe/i)
    ).toBeInTheDocument();

    // User sees "Retry payout (swap already confirmed)" button
    const retryBtn = screen.getByRole('button', { name: /Try the payout again/i });
    expect(retryBtn).toBeInTheDocument();

    // Confirm button is disabled with text "Swap already confirmed" to prevent double-swapping
    const disabledConfirmBtn = screen.getByRole('button', { name: /^Already confirmed$/i });
    expect(disabledConfirmBtn).toBeDisabled();

    // 6. User clicks "Retry payout"
    fireEvent.click(retryBtn);

    // 7. Verify order creation succeeded and executeRouterSwap was NEVER called again
    await waitFor(() => {
      expect(createOrderSpy).toHaveBeenCalledTimes(2);
    });
    expect(swapSpy).toHaveBeenCalledTimes(1); // STRICTLY 1! Never swapped twice.

    // 8. Tracker screen opens with the retried order
    // The Review pop-up closes by itself and the Paying page takes over (no extra result pop-up)
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Cash out' })).toBeNull());
    await waitFor(() => {
      expect(screen.getByText(/Payment sent/i)).toBeInTheDocument();
    });
  });
});

describe('History totals', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    storageMock.clear();
  });

  it('calculates totals metrics from stored history', () => {
    storageMock.setItem('goodcash_history', JSON.stringify([
      {
        id: '1',
        txHash: '0x1234567890abcdef',
        timestamp: Date.now(),
        amountInG: 1000,
        amountOutUsdt: 0.114,
        route: 'Reserve → USDT',
        orderId: 'order-1',
        nairaAmount: 171,
      },
      {
        id: '2',
        txHash: '0xfedcba0987654321',
        timestamp: Date.now() - 86400000,
        amountInG: 500,
        amountOutUsdt: 0.057,
        route: 'Reserve → USDT',
        orderId: 'order-2',
        nairaAmount: 85,
      },
    ]));

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ data: { sell: { rate: 1500 } } }),
      })
    );

    render(<App />);

    // Navigate to history tab (desktop nav)
    fireEvent.click(screen.getAllByRole('button', { name: /History/i })[0]);

    // Total cash outs count
    expect(screen.getByText('Cash outs')).toBeInTheDocument();
    expect(screen.getByText('1,500 G$')).toBeInTheDocument(); // Total G$ swapped
    expect(screen.getByText('₦256')).toBeInTheDocument(); // Total Naira received (171 + 85 = 256)
  });
});

describe('dev mock gates', () => {
  afterEach(() => {
    storageMock.clear();
    vi.restoreAllMocks();
  });

  it('does not apply the demo 50,000 G$ balance mock when demo mode is off', () => {
    storageMock.clear();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ data: { sell: { rate: 1500 } } }),
      })
    );

    render(<App />);

    // The balance draws its decimals smaller, in their own span, so read each balance as a whole
    const balances = [...document.querySelectorAll('.gc-phero__amount, .gc-dbal__amount')].map((el) => el.textContent?.replace(/\s/g, ''));
    expect(balances.length).toBeGreaterThanOrEqual(1);
    expect(balances.every((b) => b === '0.00G$' || b === '0G$')).toBe(true);
    expect(screen.queryByText('1,297.5')).not.toBeInTheDocument();
    expect(screen.queryByText('50,000')).not.toBeInTheDocument();
  });
});

describe('History keeps one row per swap', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    storageMock.clear();
  });

  it('merges older rows saved for the same swap and keeps the paid one', () => {
    const HASH = '0x' + 'ab'.repeat(32);
    storageMock.setItem('goodcash_history', JSON.stringify([
      { id: 'a', txHash: HASH, timestamp: Date.now(), amountInG: 5000, amountOutUsdt: 0.57, route: 'r', orderId: 'order-3',
        steps: { swapped: 'completed', sentToPartner: 'pending', paidInNaira: 'pending' } },
      { id: 'b', txHash: HASH, timestamp: Date.now() - 1000, amountInG: 0, amountOutUsdt: 0.57, route: 'r', orderId: 'order-2',
        steps: { swapped: 'completed', sentToPartner: 'completed', paidInNaira: 'completed' } },
      { id: 'c', txHash: '0x' + 'cd'.repeat(32), timestamp: Date.now() - 2000, amountInG: 1000, amountOutUsdt: 0.114, route: 'r' },
    ]));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, json: async () => ({}) }));

    render(<App />);
    fireEvent.click(screen.getAllByRole('button', { name: /History/i })[0]);

    const rows = screen.getAllByRole('button', { name: /Open details for/i });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveAccessibleName(/5,000 G\$/);
    expect(within(rows[0]).getByText('Paid')).toBeInTheDocument();
  });
});

describe('verifying is a step inside adding G$, not a banner', () => {
  const WALLET = '0x1234567890abcdef1234567890abcdef12345678';
  let verifiedNow = false;
  const loadApp = async () => {
    vi.resetModules();
    vi.stubEnv('VITE_ADDG_ENABLED', 'true');
    return (await import('./App')).App;
  };
  beforeEach(() => {
    storageMock.clear();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/verified')) return { ok: true, json: async () => ({ required: true, verified: verifiedNow }) };
        if (url.includes('/institutions/')) return { ok: true, json: async () => ({ institutions: [] }) };
        return { ok: true, json: async () => ({ data: { sell: { rate: 1500 } } }) };
      })
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  const settle = () => new Promise((r) => setTimeout(r, 60));
  const tapAdd = async () => fireEvent.click((await screen.findAllByRole('button', { name: /^Add G\$$/ }))[0]);

  it('shows no banner or warning, even to someone who is not verified', async () => {
    verifiedNow = false;
    const AppWithAdd = await loadApp();
    render(<AppWithAdd walletAddress={WALLET} />);
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledWith(expect.stringContaining('/verified?wallet=')));
    await settle();
    expect(screen.queryAllByText(/verify with gooddollar/i)).toHaveLength(0);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('tapping Add G$ shows the verify step, and carries on to Add G$ by itself once they are verified', async () => {
    verifiedNow = false;
    const AppWithAdd = await loadApp();
    render(<AppWithAdd walletAddress={WALLET} />);
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledWith(expect.stringContaining('/verified?wallet=')));
    await settle();
    await tapAdd();
    expect(await screen.findByRole('dialog', { name: /Verify with GoodDollar/i })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: /Add G\$/i })).toBeNull();

    verifiedNow = true;
    fireEvent.click(screen.getByRole('button', { name: /^I've verified$/i }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Verify with GoodDollar/i })).toBeNull());
    expect(await screen.findByRole('dialog', { name: /Add G\$/i })).toBeInTheDocument();
  });

  it('a verified person goes straight to Add G$ and never sees the step', async () => {
    verifiedNow = true;
    const AppWithAdd = await loadApp();
    render(<AppWithAdd walletAddress={WALLET} />);
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledWith(expect.stringContaining('/verified?wallet=')));
    await settle();
    await tapAdd();
    expect(await screen.findByRole('dialog', { name: /Add G\$/i })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: /Verify with GoodDollar/i })).toBeNull();
  });

  it('if the check cannot be made, they are let through (the server still decides)', async () => {
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/verified')) return { ok: false, json: async () => ({}) };
      if (url.includes('/institutions/')) return { ok: true, json: async () => ({ institutions: [] }) };
      return { ok: true, json: async () => ({ data: { sell: { rate: 1500 } } }) };
    });
    const AppWithAdd = await loadApp();
    render(<AppWithAdd walletAddress={WALLET} />);
    await settle();
    await tapAdd();
    expect(await screen.findByRole('dialog', { name: /Add G\$/i })).toBeInTheDocument();
  });
});

describe('coming back from GoodDollar face verification', () => {
  const WALLET = '0x1234567890abcdef1234567890abcdef12345678';
  const loadApp = async () => {
    vi.resetModules();
    vi.stubEnv('VITE_ADDG_ENABLED', 'true');
    return (await import('./App')).App;
  };
  let verifiedNow = true;
  beforeEach(() => {
    storageMock.clear();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/verified')) return { ok: true, json: async () => ({ required: true, verified: verifiedNow }) };
        if (url.includes('/institutions/')) return { ok: true, json: async () => ({ institutions: [] }) };
        return { ok: true, json: async () => ({ data: { sell: { rate: 1500 } } }) };
      })
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    window.history.replaceState({}, '', '/');
  });

  it('checks the chain, then takes them straight back to adding G$, and tidies the address bar', async () => {
    verifiedNow = true;
    storageMock.setItem('goodcash_verify_pending', JSON.stringify({ wallet: WALLET, intent: 'add-g', at: Date.now() }));
    window.history.replaceState({}, '', '/?gdverify=1&verified=true');
    const AppWithAdd = await loadApp();
    render(<AppWithAdd walletAddress={WALLET} />);
    expect(await screen.findByRole('dialog', { name: /Add G\$/i }, { timeout: 4000 })).toBeInTheDocument();
    expect(window.location.search).toBe('');
    expect(storageMock.getItem('goodcash_verify_pending')).toBeNull();
  });

  it('does not take ?verified=true on trust: while the chain says no, it keeps checking and opens nothing', async () => {
    verifiedNow = false;
    storageMock.setItem('goodcash_verify_pending', JSON.stringify({ wallet: WALLET, intent: 'add-g', at: Date.now() }));
    window.history.replaceState({}, '', '/?gdverify=1&verified=true');
    const AppWithAdd = await loadApp();
    render(<AppWithAdd walletAddress={WALLET} />);
    expect(await screen.findByRole('dialog', { name: /Checking your verification/i })).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 100));
    expect(screen.queryByRole('dialog', { name: /Add G\$/i })).toBeNull();
  });
});

describe('Welcome for first-time visitors', () => {
  it('shows the sand welcome when nobody has connected here, with no way into Home without signing in', () => {
    storageMock.clear();
    sessionStorage.clear();
    render(<App walletAddress={null} />);
    expect(screen.getAllByRole('heading', { name: /Your G\$,\s*now naira\./ }).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryAllByText(/your balance/i)).toHaveLength(0);
    expect(screen.queryAllByRole('button', { name: /look around/i })).toHaveLength(0);
    expect(screen.getAllByRole('button', { name: 'Use my wallet app' }).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByRole('button', { name: 'Sign in with email or passkey' }).length).toBeGreaterThanOrEqual(1);
  });

  it('people who connected here before never see Welcome or Connect wallet while their wallet reopens', () => {
    storageMock.clear();
    sessionStorage.clear();
    storageMock.setItem('goodcash_last_wallet', '0x1111111111111111111111111111111111111111');
    render(<App walletAddress={null} />);
    expect(screen.queryAllByRole('heading', { name: /now naira/ })).toHaveLength(0);
    expect(screen.queryAllByRole('button', { name: /^connect wallet$/i })).toHaveLength(0);
    // the placeholder waits 0.3 s, so a fast reopen never flickers
    expect(screen.queryByTestId('opening-wallet')).toBeNull();
    // the wallet chip already shows the saved address
    expect(screen.getAllByText('0x1111…1111')[0]).toBeInTheDocument();
  });

  it('a wallet used here before that does not reconnect gets the Welcome, and its history is not shown', async () => {
    storageMock.clear();
    sessionStorage.clear();
    storageMock.setItem('goodcash_last_wallet', '0x1111111111111111111111111111111111111111');
    storageMock.setItem('goodcash_history', JSON.stringify([{ id: 'h1', kind: 'offramp', timestamp: Date.now(), amountInG: 7777, txHash: '0xabc', steps: { swapped: 'completed', sentToPartner: 'completed', paidInNaira: 'completed' } }]));
    render(<App walletAddress={null} />);
    expect(await screen.findAllByRole('heading', { name: /Your G\$,\s*now naira\./ }, { timeout: 4000 })).not.toHaveLength(0);
    expect(screen.queryAllByText(/your balance/i)).toHaveLength(0);
    expect(screen.queryByText(/7,777/)).toBeNull();
  });

  it('after Disconnect wallet, the next visit shows the Welcome', () => {
    storageMock.clear();
    sessionStorage.clear();
    storageMock.setItem('goodcash_last_wallet', '0x1111111111111111111111111111111111111111');
    storageMock.setItem('goodcash_signed_out', '1');
    render(<App walletAddress={null} />);
    expect(screen.getAllByRole('heading', { name: /now naira/ }).length).toBeGreaterThanOrEqual(1);
  });
});
