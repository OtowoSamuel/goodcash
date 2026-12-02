/** The browser wallet that some pages read directly (typed once here for the whole app). */
declare global {
  interface Window {
    ethereum?: {
      request?: (...args: unknown[]) => Promise<unknown>;
      isMetaMask?: boolean;
      [key: string]: unknown;
    };
  }
}

export {};
