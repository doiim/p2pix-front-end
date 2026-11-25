import type { Address } from 'viem';
import { arbitrum, mainnet, sepolia } from 'viem/chains';
import type { NetworkConfig } from '@/model/NetworkEnum';
import { withRpcOverride } from '@/utils/rpcOverride';

// Contract addresses come from the contracts repo's deploys/<name>.json.
const deploys = import.meta.glob<{ p2pix: Address; token: Address }>(
  './*.json',
  { eager: true, import: 'default', base: '/p2pix-smart-contracts/deploys' },
);
const record = (name: string) => deploys[`./${name}.json`];
const p2pix = (name: string) => ({ p2pix: { address: record(name)?.p2pix } });

const ifWired = (
  name: string,
  network: NetworkConfig,
): NetworkConfig | undefined => (record(name)?.p2pix ? network : undefined);

// prettier-ignore
const prodNetworks = [
  ifWired('mainnet', {
    ...mainnet,
    rpcUrls: { default: { http: ['https://eth-mainnet.g.alchemy.com/v2/LgaUspQXUtbBxAF8qApKG8L5-FesOVLH'] } },
    contracts: { ...mainnet.contracts, ...p2pix('mainnet') },
    // Mainnet escrows BRLA, not BRZ: 18 decimals, address from deploys/mainnet.json.
    tokens: { BRLA: { address: record('mainnet')?.token, name: 'BRLA Token' } },
    aa: { bundlerUrl: 'https://api.pimlico.io/v2/1/rpc?apikey=pim_MQjrtKPAPnQ2oyfvyr128e' },
    subgraphUrls: ['https://api.studio.thegraph.com/query/1745314/mainnet/p2pix'],
    // Settlement: cowprotocol/contracts networks.json (chain 1). USDC: Circle's
    // address list. USDT: tether.to supported protocols. DAI: Sky chainlog
    // MCD_DAI. WETH: Arbitrum docs "L1 Weth". WBTC: docs.wbtc.network.
    // cbBTC: Coinbase (same address and owner on Arbitrum).
    swap: {
      apiUrl: 'https://api.cow.fi/mainnet',
      settlement: '0x9008D19f58AAbD9eD0D60971565AA8510560ab41',
      tokens: [
        { symbol: 'USDT', name: 'Tether USD', address: '0xdAC17F958D2ee523a2206206994597C13D831ec7' },
        { symbol: 'USDC', name: 'USD Coin', address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' },
        { symbol: 'DAI', name: 'Dai Stablecoin', address: '0x6B175474E89094C44Da98b954EedeAC495271d0F' },
        { symbol: 'WETH', name: 'Wrapped Ether', address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2' },
        { symbol: 'WBTC', name: 'Wrapped BTC', address: '0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599' },
        { symbol: 'cbBTC', name: 'Coinbase Wrapped BTC', address: '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf' },
      ],
    },
  }),
  ifWired('arbitrum', {
    ...arbitrum,
    rpcUrls: { default: { http: ['https://arb-mainnet.g.alchemy.com/v2/Ypckt5vbPFn6Knfwyfai0DevHqw8ukJl'] } },
    contracts: { ...arbitrum.contracts, ...p2pix('arbitrum') },
    tokens: { BRZ: { address: '0xa8940698fda5a07abaef4a5ccdf2f1bb525b47a2', name: 'Brazilian Digital Token' } },
    aa: { bundlerUrl: 'https://api.pimlico.io/v2/42161/rpc?apikey=pim_MQjrtKPAPnQ2oyfvyr128e', sponsorSweep: true },
    subgraphUrls: ['https://api.studio.thegraph.com/query/1763496/p-2-pix-arthur/arbitrum'],
    // Settlement: cowprotocol/contracts networks.json. USDC: Circle's address
    // list. USDT: docs.usdt0.to deployments ("Token", on-chain symbol USD₮0).
    // DAI: MakerDAO's official Arbitrum bridge token. WETH and WBTC: the
    // canonical bridge's tokens (L2 Gateway Router calculateL2TokenAddress of
    // the mainnet WETH/WBTC); BitGo issues no native WBTC on Arbitrum.
    // cbBTC: Coinbase, same address and owner as on mainnet.
    // The first token is the one the UI preselects.
    swap: {
      apiUrl: 'https://api.cow.fi/arbitrum_one',
      settlement: '0x9008D19f58AAbD9eD0D60971565AA8510560ab41',
      tokens: [
        { symbol: 'USDT', name: 'Tether USD', address: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9' },
        { symbol: 'USDC', name: 'USD Coin', address: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831' },
        { symbol: 'DAI', name: 'Dai Stablecoin', address: '0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1' },
        { symbol: 'WETH', name: 'Wrapped Ether', address: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1' },
        { symbol: 'WBTC', name: 'Wrapped BTC', address: '0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f' },
        { symbol: 'cbBTC', name: 'Coinbase Wrapped BTC', address: '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf' },
      ],
    },
  }),
];

// prettier-ignore
const testNetworks = [
  ifWired('sepolia', {
    ...sepolia,
    rpcUrls: { default: { http: ['https://eth-sepolia.g.alchemy.com/v2/LgaUspQXUtbBxAF8qApKG8L5-FesOVLH'] } },
    contracts: { ...sepolia.contracts, ...p2pix('sepolia') },
    tokens: { BRZ: { address: record('sepolia')?.token, name: 'Brazilian Digital Token' } },
    aa: { bundlerUrl: 'https://api.pimlico.io/v2/11155111/rpc?apikey=pim_MQjrtKPAPnQ2oyfvyr128e' },
    subgraphUrls: ['https://api.studio.thegraph.com/query/1763496/p-2-pix-arthur/sepolia'],
    // Test only. CoW's Sepolia solvers read the testnet Uniswap V2 fork
    // (factory 0xc9f18c25…e978), where the MockBRZ/WETH pair 0x802c967F…E39c
    // was seeded for this. USDC: Circle's Sepolia token, routed via WETH.
    swap: {
      apiUrl: 'https://api.cow.fi/sepolia',
      settlement: '0x9008D19f58AAbD9eD0D60971565AA8510560ab41',
      tokens: [
        { symbol: 'USDC', name: 'USD Coin', address: '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238' },
        { symbol: 'WETH', name: 'Wrapped Ether', address: '0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14' },
      ],
    },
  }),
];

const isProd = import.meta.env.VITE_APP_ENV === 'production';
const wired = (isProd ? prodNetworks : testNetworks)
  .filter((network): network is NetworkConfig => network !== undefined)
  .map(withRpcOverride);

if (wired.length === 0)
  throw new Error(
    '[networks] no wired deployments for this environment; check the contracts submodule deploys/*.json',
  );

export const Networks = wired as [NetworkConfig, ...NetworkConfig[]];

export const DEFAULT_NETWORK = Networks[0];
