# Security Policy

## Reporting a vulnerability

Report security issues **privately** — do not open public issues or PRs for them. Include: a description, the affected component, steps to reproduce, and the impact. We aim to acknowledge ASAP and agree on a fix and coordinated-disclosure timeline with you.

## Scope

- This front-end (`P2Pix-Front-End`).
- The P2Pix smart contracts (see the `p2pix-smart-contracts` submodule).
- The P2Pix prover (`api.p2pix.co`).

## Trust we rely on

P2Pix is self-custodial for signing on injected and WalletConnect EOAs and WebAuthn passkey wallets, but releasing an escrow relies on infrastructure run by third parties. We disclose each one here plainly, with no silent trust.

### Primus attestors sign the proof of Pix payment; the P2Pix prover (`api.p2pix.co`) produces it
  - _Rationale:_ Bridges off-chain Pix settlement to on-chain release with the bank's own confirmation, replayed through zkTLS, in place of a key P2Pix holds.
  - _Disclosure:_ Release of escrowed funds is gated on an attestation signed by a Primus network attestor: a node on Primus's whitelist, run in a TEE, with no slashing today. The contract accepts the attestors in `validAttestors`, a set the owner edits (add and remove) and anyone can read; an attestor that colludes with the prover can forge a proof, so the attestor set is the forgeable point. The prover holds the BB Pay credentials: the attested request carries its mTLS client certificate and a read-only OAuth token, which the attestor's TEE sees. The charge is tied to P2Pix's convênio through the convênio query in the attested URL, which the attestor signs verbatim. If the prover is unavailable, in-flight trades stall: release is possible only until the lock expires, after which the escrow returns to the seller's deposit and a buyer who already paid the Pix has no on-chain recovery. The buyer's Pix is paid into P2Pix's BB Pay account and BB settles it to the seller's registered account automatically in the same flow, so P2Pix holds the fiat only transiently; the convênio holder can refund a paid charge after release, so fiat custody stays with P2Pix. The charge's split (all of it to the seller) is set by the prover at creation and is not attested; the seller's fiat depends on P2Pix's charge creation as it already does on its refund power. The proof, once submitted, is public on the P2Pix chain and in the Primus task record on Base Sepolia: the charge's number, amount, Pix `txId`, participant number and lock id.
  - _Escape path:_ Compare `validAttestors` with Primus's node registry. An alternate release path (prover walkaway) is an open gap — see [Known open gaps](#known-open-gaps).

### Pimlico bundler + paymaster (ERC-4337 infrastructure)

- _Rationale:_ Gas sponsorship / ERC-20 paymaster improves UX; non-custodial.
- _Disclosure:_ The relayer observes transaction traffic.
- _Escape path:_ Any ERC-4337 bundler can relay the UserOp; the endpoint is a literal in `src/config/networks.ts`, so routing around Pimlico requires editing it and rebuilding (UI switch is an open gap). With no bundler at all, any funded EOA can call `handleOps` on the EntryPoint (manual, see [`docs/RECOVERY.md`](./docs/RECOVERY.md)). The backup-passkey recovery uses the same bundler; where P2Pix sponsors it (`aa.sponsorSweep`), it also relies on the sponsorship policy, which P2Pix funds and can pause (elsewhere the account pays its own gas in ETH).

### CoW Protocol order book (`api.cow.fi`) — optional swap

- **What it is:** CoW Protocol's order book, used on Ethereum mainnet and Arbitrum One (and Sepolia for testing): when the buy card's token is a swap token (USDT, USDC, DAI, WETH, WBTC or cbBTC) instead of the network's configured token (BRLA on mainnet, BRZ elsewhere), when the seller pays with one of them instead, and for the R$ prices in the account panel. The buy and sell cards open on the first swap token (USDT); opening them sends nothing, and the configured token is one pick away. The app requests quotes from it and posts the user's order; independent solvers settle the order through the GPv2Settlement contract. Orders are built, hashed and signed client-side (EIP-712 on the EOA rail, an on-chain pre-signature from the smart account); the API supplies the price and relays the order to the solvers, and the order uid it returns must equal the locally computed one.
- **What it sees or can block:** the requester's IP, the token pair, amounts and timing — quotes are requested as the user types, before any wallet action — and the user's address when an order is placed. Since the cards open on USDT, typing an amount without picking the configured token sends them. It can refuse, delay or never settle an order; it cannot move more than the signed sell limit or pay anyone but the user, and an unfilled order expires after 30 minutes with the tokens still in the user's account.
- **Escape path:** release never depends on the swap — a quote or order failure delivers the configured token and the buyer keeps it ("Ficar com BRLA" / "Ficar com BRZ") or trades it on any DEX. A live order can be withdrawn on-chain (`setPreSignature(uid, false)` or `invalidateOrder(uid)` on GPv2Settlement), not only through the API. On a regular (EOA) wallet the in-app cancel is an off-chain signature, so the exact-amount approval to the vault relayer remains after it (no extra prompt); revoke it in the wallet if unwanted.

### Swap token issuers and bridges (USDT, USDC, DAI, WETH, WBTC, cbBTC)

- **What it is:** the ERC-20s a buyer can receive, or a seller can pay with, through the optional CoW swap. Each address is a literal in `src/config/networks.ts` with its source in a comment: the issuer's own list where one exists (Circle, Tether, Sky chainlog, docs.wbtc.network, Coinbase), and Arbitrum's L2 Gateway Router (`calculateL2TokenAddress`) for the canonical-bridge tokens.
- **What it sees or can block:** nothing in the app's traffic; the risk is in the token. USDT, USDC and cbBTC issuers can freeze or blacklist balances; WBTC and cbBTC are custodial claims on BTC held by BitGo and Coinbase. WETH, WBTC and DAI on Arbitrum One are canonical-bridge tokens, so they also depend on Arbitrum's bridge: BitGo lists no WBTC deployment on Arbitrum at all. The account panel reads every listed token's balance through the configured RPC, so adding tokens adds reads, not parties.
- **Escape path:** none of them is required — pick the configured token and no swap token is touched. A token received through the swap is the user's to send or trade anywhere. The cbBTC icon (`src/assets/tokens/cbbtc.webp`) is CoinGecko's image, self-hosted; the WBTC icon is the logo from docs.wbtc.network.

### WalletConnect relay (`wss://relay.walletconnect.com`, …)

- **What it is:** transport for WalletConnect sessions.
- **What it sees or can block:** your IP and session topic.
- **Escape path:** self-host a relay or use an injected wallet.

### Magic email/Google login (`magic-sdk`, `@magic-ext/oauth2`, MIT)

- **What it is:** email and Google login through our own Magic account. The Magic-held login key is an EOA that owns the user's Kernel smart account (smart-account rail, `ARCHITECTURE.md` §2). Enabled only when `VITE_MAGIC_PUBLISHABLE_KEY` is set; the publishable key is public and ships in the bundle.
- **What it sees or can block:** Magic holds the login key (you do not hold it by default), sees your email or Google identity, IP and the messages it is asked to sign, and can block or lose access to the key. Signing is not on-device for this login, unlike injected and passkey wallets. The SDK puts the network's RPC address in the URL of its `auth.magic.link` iframe, so Magic also receives an RPC saved on the RPC próprio screen (`/rpc`), with any API key in it.
- **Escape path:** everything is in the account panel beside the offer card. The panel is in view only once the account holds a balance on a wired network: an empty account cannot add a backup passkey or export its key until it is funded.
  - While Magic works: **Enviar** moves your tokens to any address. **Exportar chave** shows your key inside Magic's own screen; the app never sees it (not yet tested against Magic).
  - Before Magic fails: **Adicionar passkey de backup** adds a second key on your device. It is as powerful as the Magic key, so guard it like a password. Each network needs its own. The account has one slot for it and the app has no screen to replace or remove one: it refuses to add a backup where one exists, checking the chain right before it sends. An install sent from another device in those same seconds still replaces the first one, so add it from one device at a time.
  - After Magic fails: **Entrar** → "Recuperar com passkey de backup" sends everything to an address you choose, with no Magic login.
  - Without the smart-account rail, the Magic key is the account: export it while Magic works. Steps: [`docs/RECOVERY.md`](./docs/RECOVERY.md). Prefer a passkey or an injected wallet for funds you cannot afford to have gated by Magic.

### Google OAuth (Magic social login)

- **What it is:** the identity provider behind "Continue with Google". The OAuth client is ours, configured in Magic; Google is redirected to and back, and Magic completes the login.
- **What it sees or can block:** Google sees that you log in to P2Pix and your IP; it can suspend the account or the OAuth client, which blocks this login method.
- **Escape path:** log in with a passkey or an injected wallet. A Google or Magic login does not carry over: funds in the Magic-owned smart account leave via Enviar in the account panel.

### Passkey (`@doiim/passkeys`; no third party beyond the RPC and Pimlico)

- **What it is:** WebAuthn login through `@doiim/passkeys` (MIT, maintained by doiim; git.p2pix.co/doiim/passkeys), pinned to an exact pre-release (`0.6.0-alpha.2`) in `package.json`, plus permissionless Kernel v0.3.1. It is a new supply-chain root: a doiim-maintained package whose own dependencies are `ox` ^0.14 and `permissionless` ^0.3. Its `smart-account` entry also supplies the backup-passkey helpers (register, install as a Kernel validator, detect, recover), so the code that can move funds from a lost-passkey account is in this package too. The key stays in your authenticator. There is no server: the public key is recovered from the WebAuthn signature (P-256 recovery), and the on-chain reads (code, nonce, ETH balance) choose between the two candidate keys; if still ambiguous, a second assertion restricted to that credential settles it. `localStorage` (`doiim:passkey*`) is a cache and session pointer only — never used as `allowCredentials`.
- **What it sees or can block:** no operator beyond the configured RPC (Alchemy, reads above) and the Pimlico bundler/paymaster below. The credential is bound to the RP id, and passkeys are enabled only on owned origins: `p2pix.co`, `demo.p2pix.co` and their subdomains, `localhost` in development, or the host named by `VITE_PASSKEY_RP_ID` (which must serve `https://<rpId>/.well-known/webauthn`). They are disabled on IPFS gateways (every CID shares one origin and could ask the passkey to sign), on ENS gateways without that override, on IP literals and on lookalike domains.
- **Escape path:** Enviar in the account panel, or use an injected wallet. The same package supplies the backup-passkey helpers for Magic accounts (a second validator on-chain, see the Magic entry); it adds no server or domain.

### Alchemy RPC + The Graph (reads)

- **What it is:** the read layer — RPC and indexed events.
- **What it sees or can block:** your addresses, read requests and query parameters. With a smart account open, its address goes to the RPC of every wired network (not only the selected one) when the panel mounts (for every connected account, in view or not), on a network or wallet switch and after a send, and again from the 30 s poll only while no result has landed yet and none is in flight; the selected network's RPC is also read every 30 s while the tab is visible. The RPC in use, the app's default or one saved in `/rpc`, also supplies the smart account's address: on the passkey and Magic rails permissionless asks it (`getSenderAddress`, an `eth_call` to the EntryPoint) instead of computing it in the browser, so a dishonest RPC can make Depositar show an address it controls. It also supplies the Pix target (`getPixTarget`, through `getParticipantID`), which becomes the charge the buyer pays: a dishonest RPC can send that fiat to itself, and the release proof cannot recover it (open gap).
- **Escape path:** point the RPC at your own node from the RPC próprio screen (`/rpc`), no rebuild; the subgraph is a config change and rebuild.

### Configured escrow token issuers (BRLA on mainnet, BRZ on Arbitrum One / Sepolia)

- _Rationale:_ Each network escrows one BRL-pegged ERC-20, named by its `tokens` key in `src/config/networks.ts`; the app reads its decimals on-chain and shows its symbol and icon from that key.
- _Disclosure:_ The token's issuer controls a contract outside this repo: it can freeze or blacklist balances (and, where upgradeable, change the token's rules), so escrowed funds can be blocked without P2Pix's involvement. The mainnet BRLA token (`0xfCB34c47f850f452C15EA1B84d51231C38A61783`) reports `symbol() = BRLA`, `name() = BRLA Token` and `decimals() = 18`, matching the amounts this app builds with `parseEther`. Its issuer, freeze/blacklist powers and upgrade authority have not been audited here; the address is not a literal in this repo but comes from the submodule's `deploys/mainnet.json`.
- _Escape path:_ Pick the network whose token you trust (Arbitrum One and Sepolia use BRZ); read the token's own owner/pause state on-chain; every P2Pix action is callable directly against the deployed contract with a wallet you control. The issuer's own terms are outside this app.

### Seller allowlist file ("Compradores confiáveis"; no server, a file passed between people)

- **What it is:** a seller's list of buyer addresses that skip the reputation limit on that seller's offers. The contract holds only the list's Merkle root. The addresses, with the nicknames the seller gave them, live in the seller's browser and in a `.json` file the seller downloads and sends to each buyer over a channel of their own choosing (e-mail, chat). The app neither sees nor can audit that channel.
- **What it sees or can block:** every buyer who gets the file, and anyone who carries or intercepts it, reads every address on the list and every nickname. The proof a buyer sends in `lock` is public and names another address of the same list. In the browser, `localStorage` holds the seller's list under `p2pix.allowlist.own.<chainId>.<seller>` and the files an account imported under `p2pix.allowlist.received.<account>`: the app shows each connected account only its own, but anyone with access to the browser profile can read all of them. Nothing here is sent anywhere. A seller who writes a new root cuts every buyer off until they get the new file; a seller who loses both the file and the browser's copy loses the addresses, since the root alone cannot give them back.
- **Escape path:** a buyer can buy without the list ("Comprar sem a lista") and keep the reputation limit; a seller can leave nicknames out, or use no list. The file is enough to build the proof and call `lock()` directly, without this app; `sellerAllowList(address)` on the contract shows the root in use, and the buy screen's "Verificação" recomputes the proof against it.

## Outbound network requests (what the app phones home to)

Every request below is triggered by **first-party** code in this front-end (not by a user-chosen wallet extension). Per `DESIGN.md`'s metadata-leak principle, treat any endpoint as a potential metadata leak: each receives at least your IP address and `Origin`, and the chain/transaction-graph ones receive your addresses and query parameters.

- **WalletConnect relay** (`wss://relay.walletconnect.com`, …) — _page load + on connect_
  - _Trigger:_ Existing-session reconnect sync, and whenever a WalletConnect session connects.
  - _Purpose:_ Relay transport for WalletConnect sessions.
  - _Data exposed:_ Client IP, session topic.
  - _Escape path:_ Self-host a WalletConnect relay or use an injected EIP-1193 wallet (no relay needed).

- **`https://*.g.alchemy.com/v2/…`** (Alchemy RPC) — _every on-chain read_
  - _Trigger:_ Every app-side EVM read: the wagmi public client's per-chain transport (`http(<first RPC URL>)` in `src/wallet/wagmi.ts`, from `src/config/networks.ts`), the passkey connector's inline client, and Magic's provider — each is handed the network's RPC URL: the app's Alchemy URL, or the one saved in `/rpc`.
  - _Purpose:_ EVM JSON-RPC reads — balances, contract reads, simulations.
  - _Data exposed:_ Read requests (addresses, calldata) made by the app on your behalf.
  - _Escape path:_ The RPC próprio screen (`/rpc`) replaces it per network for RPC reads after a reload; the subgraph URL is not replaced.
  - _Stored data:_ `localStorage` key `p2pix.rpc.<chainId>` holds the RPC address you saved for that network (it may embed your provider's API key). It stays until you press "Voltar ao padrão do app" or clear site data; per browser. The URL travels to the RPC it names; when the email/Google login is used, Magic also receives it (see its entry). A WalletConnect session proposal carries it in `rpcMap` through the relay and stores it with the paired wallet, and an injected wallet that does not know the chain receives it in `wallet_addEthereumChain`.

- **`https://api.pimlico.io/v2/<chain>/rpc`** (Pimlico) — _on user action (send / quote)_
  - _Trigger:_ User sends a UserOp or requests a paymaster quote.
  - _Purpose:_ ERC-4337 bundler + ERC-20 paymaster.
  - _Data exposed:_ UserOp traffic, sender address, fee-token balances.
  - _Escape path:_ Any ERC-4337 bundler/paymaster can be used; the endpoint is a literal in `src/config/networks.ts`, so a rebuild is required (UI switch is an open gap).

- **`https://api.studio.thegraph.com/query/…`** (The Graph) — _on user action (reads)_
  - _Trigger:_ User reads indexed events.
  - _Purpose:_ Subgraph index of on-chain events.
  - _Data exposed:_ Query (read) parameters, addresses.
  - _Escape path:_ Index, not authoritative; the chain is the source of truth. Pointing at another subgraph requires a rebuild; only `subgraphUrls[0]` is used (open gap).

- **`https://api.cow.fi/mainnet`, `https://api.cow.fi/arbitrum_one`** (CoW Protocol order book) — _on user action (amount typed with a swap token selected) and when the account panel opens_
  - _Trigger:_ Buy or sell form on Ethereum mainnet or Arbitrum One with a swap token selected, picked or opened on by default (quotes while typing an amount: two per pause, the amount and a small reference amount for the price impact), order post, order status polling every 10 s while it is live, and the account panel's R$ prices of the held tokens that have a swap pair (cached 60 s per token).
  - _Purpose:_ Price quotes and order relay to solvers; settlement is on-chain.
  - _Data exposed:_ Token pair, amounts, timing; the address when an order is placed.
  - _Escape path:_ Pick the configured token (BRLA or BRZ) before typing an amount — the trade then makes no request; the panel quotes only the held tokens that have a swap pair. The endpoint is `swap.apiUrl` in `src/config/networks.ts`.
  - _Stored data:_ `localStorage` key `p2pix:sell-swap:<chainId>:<owner address>` holds the seller's live sell-side order: its uid, the token paid and the offer's participant data (CPF/CNPJ, bank account, branch, ISPB, amount) that the deposit needs once the order fills. It lets a reload resume the order instead of stranding the BRZ it delivers. It is removed on a successful deposit, on "Ficar com", when the order expires or is cancelled, and when another swap starts; otherwise it stays until the user clears site data. Per browser and per account, never sent anywhere but back to the prover when the deposit registers the seller.

- **`https://api.p2pix.co` / `https://demo.api.p2pix.co`** (P2Pix prover) — _on user action (trade)_
  - _Trigger:_ Seller registration (`/register`), buyer charge creation (`/request`), release polling (`/release`).
  - _Purpose:_ Pix charge creation and the proof of Pix payment.
  - _Data exposed:_ The seller's CPF/CNPJ, bank account, branch and ISPB; the trade amount; the participant number; the lock id and chain; the solicitation number.
  - _Escape path:_ No alternate path today (prover walkaway open gap).
  - _Stored data:_ `localStorage` key `p2pix.solicitation.<chainId>.<p2pix contract>.<lockID>` holds the lock's charge: the solicitation number and the Pix "copia e cola" string. It lets a reload reuse the charge instead of creating (and billing) another. It stays until the user clears site data; per browser, never sent anywhere but back to the prover.

The build's Content-Security-Policy (`vite-plugins/csp.ts`) keeps `connect-src` open to any `https:`/`wss:` origin, so it does not limit which of the parties above, or any other, the app contacts — see open gaps.

## Known open gaps

- **Prover walkaway path** fails today — no alternate release if `api.p2pix.co` is down.
- **Reproducible build + signed release manifest** — CID pinned, but no rebuild cross-check or signed manifest.
- **Configurable-infra switch** — the RPC is switchable from the UI (`/rpc`); the bundler/paymaster and the subgraph are overridable only in code.
- **Smart-account address from the RPC** — the Kernel address that Depositar shows is the RPC's `getSenderAddress` answer, not computed in the browser.
- **ENS anchor** — not yet wired.
- **`.onion` mirror** — not yet wired.
- **Strict `connect-src`, SRI and gateway headers** — the build's CSP blocks inline and foreign-origin scripts and frames, but on a shared IPFS gateway its `'self'` is the gateway's origin, so a script under another CID there counts as the app's; its `connect-src` allows any `https:`/`wss:` origin; assets carry no SRI `integrity`; `frame-ancestors`, HSTS and other header-only directives are not set by this repo.
- **Signing & wallet hardening** — allowance-revoke UI, human-readable signing preview (no blind signing), explicit chainId assertion inside the write methods, simulation on `deposit`/`approve`, dependency provenance. (Approvals are already exact-amount; see the signing rails in ARCHITECTURE.md.)

### Pinata (release pinning)

- **What it is:** a second pin of every release, uploaded from CI over HTTPS as a CAR (`uploads.pinata.cloud`, `car=true`) — the same bytes our kubo node holds.
- **What it sees or can block:** the full build bytes and CI's IP; it can refuse or drop the pin. Availability only, never content: the CID is computed in CI with a pinned kubo and checked against the CID Pinata reports back, so a wrong pin fails the deploy instead of shipping.
- **Escape path:** the CAR is a plain file — pin it at any other service or self-hosted node. Our kubo node and `ipfs://<CID>` remain authoritative.

## Design-baseline compliance

✅ met · ⚠️ partial or unverified · ❌ open gap. Ratings follow the shipped behavior in [`ARCHITECTURE.md`](./ARCHITECTURE.md) and the [Trust we rely on](#trust-we-rely-on) entries above; they are updated on every release, and a ⚠️ stays ⚠️ until `ARCHITECTURE.md` substantiates the item. Items not yet met are also tracked under [Known open gaps](#known-open-gaps).

| Baseline item (from `DESIGN.md`) | Status | Evidence / open gap |
| --- | --- | --- |
| Self-custody everywhere | ✅ | Signing is client-side on both rails (`ARCHITECTURE.md` §2); no backend key custody. Crypto escrow is non-custodial; fiat transits P2Pix's BB Pay account during settlement — a named custody deviation, see the prover entry. |
| No centralized relay / session node | ⚠️ | WalletConnect relay is the mobile connection hub, and Magic holds the email/Google login key; injected wallets and passkeys avoid both. |
| Zero telemetry endpoints | ✅ | The app ships no analytics. WalletConnect telemetry is disabled; the remaining wallet-related endpoints are the WalletConnect relay (only on use) and Magic, listed above. |
| Open standards + readable artifacts | ✅ | Both public and forkable: this front-end under MIT, the release prover (`zkPix`) under AGPL — see `ARCHITECTURE.md` §Prover. |
| License commitment | ✅ | MIT here (permissive, accepted); dependencies are MIT or Apache-2.0 (`@doiim/passkeys`, `magic-sdk`, `@walletconnect/*`); the release prover is AGPL — copyleft, preferred — and outside this front-end. No source-available component in this front-end. A no-relicense pledge is not yet recorded. |
| Verifiable data layer | ❌ | Reads are single-source per concern (Alchemy RPC, The Graph); no light client or deterministic replay. |
| Content-hash distribution + ENS anchoring | ⚠️ | IPFS pin + IPNS anchored by a DNS TXT record; ENS and a `.onion` mirror are not shipped. |
| Structural metadata hardening | ⚠️ | The build's CSP (`vite-plugins/csp.ts`) lets scripts, styles, images and fonts load only from the app's own origin (images and fonts also as `data:`) and frames only from Magic and WalletConnect Verify. The connect UI loads no remote wallet lists or images; Magic loads its own iframe when email/Google login is used. The remaining CSP and header gaps are under [Known open gaps](#known-open-gaps). |
| Reproducible, signed releases | ❌ | Rebuilding a tag to its recorded CID is an open gap; releases are not signed. |
| Explicit privacy boundaries | ✅ | Metadata-only guarantee; on-chain content is public |
| Signing safety | ⚠️ | Exact-amount approvals, chainId checks and wallet-visible actions; CoW swap orders are built locally with the buyer as receiver, their EIP-712 domain pins the chain and settlement contract, and the relayer approval covers exactly the order's sell limit. No EIP-4361 (no off-chain auth) and no documented tx simulation. |
| Read-path metadata hygiene | ❌ | Reads go through shared RPC/indexer endpoints by default; the RPC is user-configurable from `/rpc`, the subgraph only in code. |
| Zero option | ❌ | Contract writes are callable directly (✓), but escrow release has no intermediary-free path today; the Bacen ask ([bacen/pix-api#61](https://github.com/bacen/pix-api/issues/61)) is the primary route to one. The optional CoW swap has one: keep the released configured token. |
| User-controlled defenses | ✅ | No default blocklists, venue steering, or opaque AI in the shipped app. |
| Cross-layer review | ⚠️ | The zkPix design places the forgeable point in the `validAttestors` set and the prover's BB Pay credentials — a disclosed relocation of the chokepoint, not an elimination. |
| Two-pillar review before ship | ⚠️ | This document is the record; there is no automated CI gate yet. |
| Walkaway test | ❌ | Release halts if the P2Pix prover is unavailable, and deploy/rebuild depends on our CI, DNS, and manual CID notes. |
| Subtraction / no team lock-in | ⚠️ | Deploy pipeline and prover are team-run; handoff paths are not yet documented. |
| Deviation-by-consent | ✅ | Every deviation is listed here with its escape path. |

## Safe harbor

Good-faith research that does not harm users or break the law is welcome. We will not pursue action against researchers who follow this policy.
