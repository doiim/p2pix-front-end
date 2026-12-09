import type { Chain } from 'viem';
import { createConfig, connect, http, injected } from '@wagmi/core';

import { passkeyConnector } from '@doiim/passkeys/wagmi';

import { env, PASSKEY_SHARED_SUFFIXES, rpId } from '@/config/aa';
import { DEFAULT_NETWORK, Networks } from '@/config/networks';
import { isAaAvailable } from '@/blockchain/aa/aaContext';
import { useUser } from '@/composables/useUser';
import type { NetworkConfig } from '@/model/NetworkEnum';
import { walletConnectConnector } from '@/wallet/walletConnect';
import {
  MAGIC_CONNECTOR_ID,
  completeOAuthRedirect,
  isMagicEnabled,
  magicConnector,
} from '@/wallet/magic';
import { t } from '@/i18n';

const buildPasskeyConfig = () => {
  // The bundler URL comes from the chain; the sponsorship policy from env. A
  // passkey account has no EOA to fall back to, so without both the login
  // could not transact — disable passkeys instead. No rpId means the page is
  // not on an owned origin (e.g. a shared IPFS gateway): passkeys stay off.
  if (rpId && isAaAvailable(DEFAULT_NETWORK)) {
    return {
      chainId: DEFAULT_NETWORK.id,
      rpId,
      sharedSuffixes: PASSKEY_SHARED_SUFFIXES,
      isChainSupported: (c: Chain) => isAaAvailable(c as NetworkConfig),
      rpName: 'P2Pix',
      userName: 'P2Pix',
      displayName: t('wallet.prompt.passkeyName'),
    };
  }
  if (!rpId) {
    console.warn(
      '[passkey] origin is not an owned rpId; passkey login disabled',
    );
    return undefined;
  }
  console.warn(
    '[passkey] network.aa.bundlerUrl / VITE_PIMLICO_SPONSORSHIP_POLICY_ID not set; passkey login disabled',
  );
  return undefined;
};

const buildWalletConnect = () => {
  const projectId = env('VITE_WALLETCONNECT_PROJECT_ID');
  if (!projectId) {
    console.warn(
      '[walletconnect] VITE_WALLETCONNECT_PROJECT_ID not set; WalletConnect disabled',
    );
    return [];
  }
  return [
    walletConnectConnector({
      projectId,
      metadata: {
        name: 'P2Pix',
        description: t('wallet.prompt.siteDescription'),
        url: window.location.origin,
        icons: [new URL('p2pix.svg', document.baseURI).href],
      },
    }),
  ];
};

const passkeyConfig = buildPasskeyConfig();

/**
 * Passkey login is a Kernel-account rail, so the connect modal offers it only
 * while the app-selected chain has an AA rail; the connector enforces the same
 * rule through `isChainSupported`.
 */
export const isPasskeyAvailable = (): boolean =>
  isAaAvailable(useUser().network.value);

const passkey = passkeyConfig ? passkeyConnector(passkeyConfig) : undefined;

export const wagmiConfig = createConfig({
  chains: Networks,
  transports: Object.fromEntries(
    Networks.map((c) => [
      c.id,
      http(c.rpcUrls.default.http[0], { batch: true }),
    ]),
  ),
  // Concurrent contract reads collapse into one Multicall3 eth_call; a chain
  // without multicall3 in its definition reads one call at a time.
  batch: { multicall: true },
  connectors: [
    injected(),
    ...buildWalletConnect(),
    ...(passkey ? [passkey] : []),
    ...(isMagicEnabled ? [magicConnector()] : []),
  ],
});

const isBusy = (status: string) =>
  status === 'reconnecting' || status === 'connecting';

const RECONNECT_WAIT_MS = 10_000;

// The mount-time reconnect rebuilds the connection map when it ends; a connect
// made while it runs can be dropped by it. A stalled reconnect (dead relay,
// unreachable Magic iframe) must not strand callers: after a bounded wait we
// proceed, and the call that follows surfaces its own failure where the user
// can act on it. The late timer is a no-op — stop() and resolve() are both
// idempotent.
export const reconnectSettled = () =>
  new Promise<void>((resolve) => {
    if (!isBusy(wagmiConfig.state.status)) return resolve();
    const stop = wagmiConfig.subscribe(
      (state) => state.status,
      (status) => {
        if (isBusy(status)) return;
        stop();
        resolve();
      },
    );
    setTimeout(() => {
      stop();
      resolve();
    }, RECONNECT_WAIT_MS);
  });

// Back from Google OAuth: finish the Magic login, then expose it to wagmi.
void completeOAuthRedirect()
  .then(async (done) => {
    const connector = wagmiConfig.connectors.find(
      (c) => c.id === MAGIC_CONNECTOR_ID,
    );
    if (!done || !connector) return;
    await reconnectSettled();
    await connect(wagmiConfig, { connector });
  })
  .catch((error) => console.error('[magic] OAuth redirect failed', error));
