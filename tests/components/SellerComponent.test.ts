import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, nextTick } from 'vue';
import SellerComponent from '@/components/SellerSteps/SellerComponent.vue';
import { quoteBrzCost } from '@/blockchain/swap';

// The card's own state and the quote are what this test drives: everything
// that would reach a query client, a wallet or a router is stubbed.
// Vitest hoists these factories above the static imports, so `vue` has to be
// imported inside them (a static import is not initialized yet at that point).
vi.mock('@/composables/useUser', async () => {
  const { ref } = await import('vue');
  const network = ref({ id: 42161, name: 'Arbitrum One' });
  return {
    useUser: () => ({
      network,
      selectedToken: ref('BRZ'),
      showToast: vi.fn(),
    }),
  };
});

vi.mock('@/composables/useCardToken', async () => {
  const { ref } = await import('vue');
  return { useCardToken: () => ref('USDC') };
});

vi.mock('@/model/BuyToken', () => ({
  findSwapToken: () => ({
    symbol: 'USDC',
    name: 'USD Coin',
    address: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
  }),
}));

vi.mock('@/blockchain/swap', () => ({
  IMPACT_WARN_BPS: 100,
  quoteBrzCost: vi.fn(),
}));

vi.mock('@/queries/wallet', async () => {
  const { ref } = await import('vue');
  return {
    useWalletAddress: () => ref(null),
    useSellerApprovalQuery: () => ({
      data: ref(null),
      isError: ref(false),
      isFetching: ref(false),
      refetch: vi.fn(),
    }),
  };
});

vi.mock('@/blockchain/allowlist', () => ({
  readAllowlistRoot: vi.fn(async () => null),
}));

vi.mock('@/blockchain/sellerMethods', () => ({
  needsApproval: vi.fn(() => false),
}));

vi.mock('@/wallet/useConnectModal', () => ({
  useConnectModal: () => ({ open: vi.fn() }),
}));

vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }) }));

vi.mock('@vueuse/core', () => ({ onClickOutside: vi.fn() }));

vi.mock('@/assets/infoCircle.svg', () => ({
  default: { template: '<svg />' },
}));
vi.mock('@/assets/pencil.svg', () => ({ default: { template: '<svg />' } }));

vi.mock('@/components/ui/CustomButton.vue', () => ({
  default: { template: '<button />' },
}));
vi.mock('@/components/ui/ToggleSwitch.vue', () => ({
  default: { template: '<div />' },
}));
vi.mock('@/components/Swap/TokenSelector.vue', () => ({
  default: { template: '<div />' },
}));
vi.mock('@/components/Swap/SwapFailureBanner.vue', () => ({
  default: { template: '<div />' },
}));
vi.mock('@/components/Swap/CowQuoteNotice.vue', () => ({
  default: { template: '<div />' },
}));

const mockedQuote = vi.mocked(quoteBrzCost);

const typeOffer = async (host: HTMLElement, value: string) => {
  const input = host.querySelector<HTMLInputElement>('input[type="number"]');
  if (!input) throw new Error('offer input not rendered');
  input.value = value;
  input.dispatchEvent(new Event('input'));
  await nextTick();
};

describe('SellerComponent cost quote', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockedQuote.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('discards an in-flight quote when the amount changes', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const app = createApp(SellerComponent);
    app.mount(host);

    const first = Promise.withResolvers<{
      cost: bigint;
      decimals: number;
      impactBps: number;
    }>();
    mockedQuote.mockImplementationOnce(() => first.promise);

    await typeOffer(host, '10');
    await vi.advanceTimersByTimeAsync(500);
    expect(mockedQuote).toHaveBeenCalledTimes(1);

    // A new amount arrives while the first quote is still in flight.
    await typeOffer(host, '20');
    first.resolve({ cost: 999n, decimals: 6, impactBps: 0 });
    await vi.advanceTimersByTimeAsync(0);
    await nextTick();

    // The old quote must not become the new amount's ceiling during the debounce.
    expect(host.textContent).not.toContain('Custo máximo');

    app.unmount();
    vi.clearAllTimers();
  });
});
