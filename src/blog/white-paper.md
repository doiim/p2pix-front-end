***Reading this paper.** Most sections open with a figure whose caption states the section's claim in one sentence. The figures and captions alone are a complete fast read; the text under each is the full argument. Values in ⟨angle brackets⟩ are not yet decided.*

## Abstract

A peer-to-peer exchange of reais and crypto: using Brazil’s fiat currency on its payment system called Pix, a buyer pays a seller using their bank accounts and receives tokens from an escrow smart contract without a centralized exchange, a custodian or any kind of platform or middleman that can freeze or seize funds from either side. p2pix removes counterparty risk and the need for trust between the peers trading. The buyer and the seller don’t need to know or trust each other and no one can steal funds or default on payments regardless of whether it’s the crypto or fiat side of the trade.

p2pix works as a decentralized exchange that bridges fiat and crypto, with an interface similar to Uniswap's. It is trustless by design, combining the speed of Pix with the decentralization of a blockchain. Taking the intermediary out of the trade takes out its fees and its risk; the aim is to be the cheapest way to buy crypto in Brazil. Each trade serves both directions: the buyer's way into crypto and the seller's way out to reais.

The oracle of the transaction is meant to be the central bank itself. Every Pix already carries an end-to-end identifier. A proof bound to it, to be issued by the central bank and checkable by anyone like a transaction hash, would let a smart contract verify cryptographically that the payment happened and release tokens on any EVM chain. The people responsible for Pix at the Banco Central have told us they intend to provide that proof. Until they do, the oracle is Banco do Brasil, Brazil's largest state-controlled bank by total assets. Independent attestors, using zkTLS in MPC mode and trusted execution environment hardware, vouch for what the bank's API reports, so no single operator can forge a payment.

By disintermediating CEXs with Pix, p2pix lets payments settle in seconds on infrastructure the central bank operates. Our smart contract is an escrow in which a seller deposits tokens against a Pix key (an alias for a bank account), a buyer locks part of that deposit for a fixed number of blocks and pays the seller over Pix, and a proof that the payment settled releases the tokens to the buyer.

That proof is a zkTLS attestation of the responsfe of Banco do Brasil's payment API, so no operator key sits in the release path; a central-bank-issued attestation would remove the attestor as well, and the contract accepts one.

## 1. Introduction

![routes from reais to tokens · 4 routes, the party on the fiat leg marked](white-paper/figure-1.png)

***Figure 1.* Every existing route has a party that can freeze or lie about the fiat leg; p2pix replaces that party with an escrow and a proof.**

Brazil is Latin America's largest crypto market, with US$252.5 billion of activity in the twelve months to June 2026 ([Chainalysis](https://www.chainalysis.com/blog/latin-america-crypto-adoption-2026/)). Every route from reais to tokens that is live in Brazil today passes through a party that can freeze or lie about the fiat leg. A centralized exchange holds both legs. A stablecoin issuer's on-ramp holds the fiat until it mints. A peer-to-peer marketplace holds the tokens in its own escrow and releases them when its operator, or a dispute desk reading screenshots, decides a payment happened. Since February 2026, Brazil's licensing regime for virtual-asset service providers has been consolidating those routes further around authorized, custodial intermediaries. Individuals who trade outside those intermediaries keep light obligations: up to R$35,000 a month there is no DeCripto filing and no capital-gains tax on sales (section 12). Liquidity can therefore move between individuals on p2pix without paperwork, while larger traders file and pay as they would anywhere else.

What these routes share is not custody for its own sake. It is the absence of a primitive: a portable proof that a Pix payment happened, which anyone can verify without access to the account that received it. Pix still does not issue such proof. Without it, someone has to be trusted to say that the money moved, and that someone becomes the custodian, the arbiter and the chokepoint.

This paper proposes two components and nothing else. An escrow contract in which the seller's tokens are locked for a bounded time against a specific buyer, and a proof of Pix that releases them: an attestation, verifiable on chain, that the bank's own payment API reported the matching payment as settled. The escrow holds tokens, never money; the proof replaces the arbiter; no party in the design can take either side's funds or decide a trade on their behalf. Like the [Bitcoin white paper](https://bitcoin.org/bitcoin.pdf), it puts a proof where a trusted third party would sit.

p2pix was built as a joint venture between doiim and Futarchy and started at the Ethereum São Paulo hackathon in September 2022. It was then accelerated in [LIFT Learning](https://github.com/liftlearning/P2Pix-Front-End), a programme of the Banco Central do Brasil: over six months, a team of five developers and a designer, financed by Mercado Bitcoin and led by doiim, built the MVP. The contracts, the front end and the proof pipeline are open source.

The rest of this paper describes the rail, the escrow, the proof and the organization that governs them, in that order.

## 2. Pix as public infrastructure, and the central bank proof  that will the oracle of the transaction

![Pix message flow · payer to payee through the SPI, and who can query](white-paper/figure-2.png)

***Figure 2.* Pix settles in seconds on infrastructure the central bank operates, and still does not issues a proof a third party can check, but it intends to do so.**

Pix is an instant-payment arrangement created, owned, operated and regulated by the Banco Central do Brasil. It is free for individuals by rule, available every hour of every day, and settles interbank transfers in seconds through the central bank's own settlement system, the SPI. In 2025 it carried [79.8 billion transactions worth R$35.36 trillion](https://www.gazetadopovo.com.br/economia/pix-bate-recorde-historico-e-movimenta-r-35-trilhoes/) (about US$6.3 trillion at [2025's average rate of R$5.58 per dollar](https://www.numerando.com.br/cambio/dolar-americano/2025)); 148 million individuals and 12.8 million companies sent or received at least one Pix that year. Registered keys passed [one billion on 30 September 2026](https://agenciabrasil.ebc.com.br/economia/noticia/2026-10/pix-ultrapassa-1-bilhao-de-chaves-cadastradas-no-brasil). The SPI's [2025 annual report](https://www.bcb.gov.br/content/estabilidadefinanceira/relatorios_SPI/relatorio_anual_spi_2025.pdf) records 907 participants, 99.98% availability against a 99.90% minimum, and 99% of interbank Pix settled in under 4.6 seconds. Merchants pay 0.89% to 1.45% at the large banks, against 2.5% to 5% for credit cards; in 2025 Pix took 45% of retail payment volume.

That is the rail. What it does not issue is a proof. Every Pix carries a 32-character EndToEndId that travels in the settlement messages between the payer's and the payee's institutions, but so far the only query on it runs under the receiving institution's authorization, for its own client. The PDF or image a bank shows after a transfer is, in the words of the industry that handles them, only a visual representation of the operation, and it is routinely forged. A seller who receives a Pix can see it; nobody else can check it. The request for a verifiable payment identifier, usable by a payee or any third party, was opened on the central bank's API repository around Pix's launch ([bacen/pix-api #61](https://github.com/bacen/pix-api/issues/61)) and remains open; the lead of the Pix project replied there that a central tracking service was considered in 2018 and deprioritized, with no final position. In private conversations, the people responsible for Pix at the Banco Central have told us they intend to provide such an identifier; once they do, p2pix will no longer need zkTLS to prove a Pix (section 4).

The contrast with private rails matters for what follows. The applications that peer-to-peer protocols abroad ride on, such as Venmo or Revolut, reserve the contractual right to limit or close an account, and some name peer-to-peer crypto trading as a monitoring factor. A Brazilian cannot be removed from Pix by a private company's terms of service; Pix access runs through a licensed institution, and the account relationship is the only gate. Pix is public infrastructure in the plain sense: it belongs to the central bank, every large account provider must offer it, and it costs individuals nothing. A proof of Pix, once it exists, is therefore a proof about public infrastructure, not about one company's ledger.

## 3. The escrow protocol

![trade sequence · 8 messages across seller, contract, buyer, bank, attestor and CoW Swap](white-paper/figure-3.png)

***Figure 3.* The contract holds tokens and never money; the reais go straight from the buyer to the seller, and only an attestation of the bank's record releases the lock.**

The protocol is one contract with four moves. A seller **deposits** tokens against a Pix key: the deposit names the token, the amount, the key that must receive the reais, and optionally a Merkle root of buyers the seller is willing to trade with. A buyer **locks** part of a deposit: the lock names the seller, the token and the amount, and it holds for a fixed number of blocks. The buyer then pays the seller directly over Pix, outside the contract, in a Brazilian-real stablecoin's worth of reais for the amount locked. Anyone **releases** the lock by submitting a proof that the bank's payment API reported a settled payment that matches it; the contract verifies the proof and transfers the tokens to the lock's buyer, whoever submitted the proof. If no valid proof arrives before the lock expires, anyone **unlocks** it and the tokens return to the seller's deposit. A seller withdraws an unlocked deposit at any time.

Three properties follow from the moves. The contract holds tokens, never money: the reais go from the buyer's bank account to the seller's, and the contract only learns that they did. Release is permissionless and always pays the lock's buyer, so a proof cannot be redirected and a buyer does not depend on anyone to claim what they paid for. And every proof is accepted once, keyed on the bank's transaction identifier, so a payment cannot release two locks. Also, nobody can extend a lock, and locked tokens cannot be withdrawn until release or expiry.

The proof is bound to the lock, not only to an amount. The payment request the bank records carries a reconciliation code that the protocol sets to the chain and lock identifiers, so the attested bank record names the lock it pays for; a proof for one lock cannot release another, even for the same seller and amount.

Deposits are filled in the order they were made. A lock goes to the oldest deposit that can cover the whole amount requested, so a deposit too small for a request is passed over and keeps its place. This order will be decided at the smart-contract level.

![lock states · deposit, active, released, expired](white-paper/figure-4.png)

***Figure 4.* A lock ends in a release or an expiry; there is no state in which a person decides.**

The asset the buyer wants is usually not the asset that settles the Pix leg. The Pix leg settles in a Brazilian-real stablecoin, one of BRLA, BRLV or BRZ, because that is the unit a real can be swapped for at par. BRZ is the first configured. Each issuer's backing, redemption terms and any power to freeze balances are the asset's own trust, outside the protocol. When the buyer chose USDT, ETH or another token, the interface places an order on CoW Swap from the buyer's account as soon as the lock is released: a signed intent with a limit price and a deadline, settled by competing solvers in a batch, with no gas paid by the buyer and no fill if the price moves past the limit. The buyer sees one purchase; the chain shows two steps, a release and a swap, and this paper states both. ⟨Who signs the intent for a smart account, the limit-price policy and the behaviour on a missed fill are to be stated here.⟩

The contract charges no fee at launch. A protocol fee, and the token issuance tied to it, is a roadmap feature described in section 10. Tokens are allow-listed by governance; trusted forwarders let a relayer pay gas for a user without taking custody.

## 4. Proof of Pix: two stages

![trust base per stage · oracle, attestor, contract](white-paper/figure-5.png)

***Figure 5.* In stage 1 the bank is the oracle and an attestor signs what its API returned; in stage 2 the central bank signs its own record and the attestor leaves the trust base.**

The question the whole design answers is: who can lie about the fiat leg? Two words keep the answer honest. The **oracle** is the institution whose records settle whether the Pix happened. The **attestor** is the party that signs a statement about what the oracle's server returned. The attestor vouches for the oracle's answer; it is not the oracle, and the bank's own certificate never signs anything. Today the attestor is a single party; it will become a threshold of independent attestors running zkTLS in MPC mode inside trusted execution environments, as set out below.

### Stage 1: Banco do Brasil as the oracle, through zkTLS

Banco do Brasil is Brazil's largest state-controlled bank by total assets, with [R$2.58 trillion in June 2026](https://trademap.com.br/noticias/news-8201683) (about US$500 billion at [June's closing rate of R$5.18 per dollar](https://www.numerando.com.br/indices/dolar/2026)) against [R$2.39 trillion](https://www.prnewswire.com/br/comunicados-para-a-imprensa/caixa-economica-federal-lucro-liquido-recorrente-de-r-3-9-bilhoes-no-2t26--crescimento-de-5-9-em-12-meses-302861070.html) (about US$460 billion) at the wholly state-owned Caixa. Plain TLS cannot be shown to a third party. The session key is symmetric and the data is not signed, so the server's certificate proves who the server is, not what it said. zkTLS relocates that gap to an attestor. The approach descends from DECO and [TLSNotary](https://tlsnotary.org/blog/2026/04/22/proxy-mode); [Reclaim](https://blog.reclaimprotocol.org/posts/zk-in-zktls) is another implementation. p2pix uses the [Primus](https://docs.primuslabs.xyz/primus-network/tech-intro) implementation, which works in two modes: in MPC mode the attestor co-runs the TLS session, so the client cannot alter the transcript; in proxy mode the attestor relays the encrypted traffic and the client proves knowledge of the plaintext, with the added assumption that the attestor is talking to the intended server. In both, the attestor signs a statement that an HTTPS request to a given URL returned data matching given conditions.

The release path is this statement, checked on chain. The contract reconstructs the URL of the bank's payment-request endpoint from its own parameters, and requires five values resolved from the bank's JSON response: the requested amount, the amount actually settled, the receiving key, the bank's transaction identifier, and the reconciliation code. It then checks that the requested amount equals the lock amount, that the settled amount is at least the lock amount, that the receiving key is the seller's, that the reconciliation code names this chain and this lock, that the attestation is no older than one hour and not from the future, that the mode is one of the two above, that the attestation was issued to the protocol's prover, and that the signer is in the set of attestors governance accepts. The bank's transaction identifier is the replay key. The zkTLS signature format is ported from Primus's own [network contracts](https://github.com/primus-labs/network-contracts).

**The proof record. The contract checks each field against the lock.**

| Field | Role |
| --- | --- |
| Commitment *com* | Binds the payment to the chain, lock, seller, amount, and target. |
| Amount | Equals the lock amount. |
| Payee | The seller's Pix target. |
| EndToEndId | The payment identifier; the replay key. |
| Timestamp | The freshness window. |
| Signer | The central bank in the target; the attestor set in the bridge. |

Two honest limits. First, the attested request is made with p2pix's own credentials at the bank, so the proof is of p2pix's authenticated view of the bank's record, not of the buyer's bank session. Banco do Brasil was chosen first for that reason: a stable, documented, sandboxed machine API over mutual TLS, which avoids the certificate pinning and anti-automation defences that break attestations of consumer banking apps. Banco do Brasil's API is the first attested source; other initiators' APIs follow, and p2pix intends to become one through a Brazilian subsidiary (section 9).

### Stage 2: the Banco Central as the oracle

The same contract accepts a second kind of release: an attestation issued by the operator of the settlement system itself, bound to the EndToEndId. That is what [bacen/pix-api #61](https://github.com/bacen/pix-api/issues/61) asks for: an identifier or authenticity code that lets a payee or any third party confirm a Pix happened, as a blockchain transaction hash does. In conversations with the team, the people responsible for Pix at the Banco Central have recognised that a verifiable payment identifier, usable by parties without access to the receiving account, is needed independently of p2pix, and have said they intend to provide it. No such feature exists yet and none is on the published agenda ([Fórum Pix, March 2026](https://www.bcb.gov.br/content/estabilidadefinanceira/pix/Forum_Pix_Plenaria/20260326-Forum_Pix.pdf)); the contract keeps a signer slot open for it, and the day it exists the attestor leaves the trust base. This adds no new trusted party: whoever holds reais already trusts the Banco Central as issuer of the currency and operator of Pix.

**The trust base per stage.**

| Stage | What the on-chain check proves | Who must be honest | Status |
| --- | --- | --- | --- |
| 1 · Banco do Brasil as oracle, zkTLS | An accepted attestor attests that an HTTPS request to the bank's API returned a record matching this lock | The attestor set (one member today); the bank's API; the parameters governance sets | Contracts on a mainnet; on beta until audit and a multi-member attestor set |
| 2 · Banco Central as oracle | The settlement system's operator asserts this Pix settled | The Banco Central | Requested; no feature exists yet |

Two residual risks are stated here and carried into section 11. A zkTLS proof is evidence about a server's response at a moment in time; it does not prove the absence of a later reversal, and Pix has a refund mechanism which is already a concern for any P2P transaction, and should be mitigated by the reputation system on our smart contracts and diligence already done by the banks themselves when transactions are disputed . The one-hour freshness window and the settled-amount check bound that risk without removing it. And an attestor could, in principle, attest a fabricated session: in proxy mode if it can intercept the server connection, in either mode if it colludes. The attestor set has one member today. The design closes that gap with MPC-mode attestation and a threshold of attestors running inside trusted execution environments, so that no single operator can forge an attestation; a TEE in turn moves trust to its hardware vendor's attestation chain and has had published vulnerabilities, which is why the word *trustless* in this paper describes the design and *trust-minimized* describes the deployment on the way there.

## 5. Reputation, limits and allowlists

A buyer's exposure is bounded by a limit that grows with the buyer's record. The contract keeps, per buyer, a credit counter in whole tokens. The amount a buyer may lock at once is

<math display="block"><mi>limit</mi><mo>(</mo><mi>c</mi><mo>)</mo><mo>=</mo><msub><mi>L</mi><mn>0</mn></msub><mo>+</mo><mfrac><mrow><msup><mn>10</mn><mn>6</mn></msup><mi>c</mi></mrow><msqrt><mn>2.5</mn><mo>×</mo><msup><mn>10</mn><mn>11</mn></msup><mo>+</mo><msup><mi>c</mi><mn>2</mn></msup></msqrt></mfrac></math>

where c is the buyer's accumulated credit and L₀ is the initial limit. A new buyer may lock up to L₀ tokens; the limit rises roughly in proportion to credit at first and approaches an asymptote of about L₀ + 1,000,000 tokens. Locks of 100 tokens or less are exempt from the limit, so a first trade never needs a history. A hard cap of 1,000,000 tokens per lock applies regardless of credit until we move out of beta.

| Credit (tokens released) | Limit per lock (tokens) |
| --- | --- |
| 0 | L₀ |
| 1,000 | L₀ + 2,000 |
| 10,000 | L₀ + 19,996 |
| 100,000 | L₀ + 196,116 |
| 1,000,000 | L₀ + 894,427 |

Credit accrues when a lock is released, in the amount released; when a third party submits the proof, the credit is split between the buyer and the submitter. Credit halves when a lock expires unreleased, with a floor of 100, so a buyer who locks and does not pay loses most of their room and keeps enough to recover with small trades. The curve is a parameter of the deployed contract and can be changed by governance.

A seller may restrict who can lock their deposit. The deposit carries an optional Merkle root; a buyer whose address is in the tree supplies a proof with the lock, and a lock made through an allowlist bypasses the reputation limit, since the seller has chosen the counterparty. A seller who trades with a known circle therefore never waits for strangers to build credit, and a seller who trades with anyone is protected by the limit.

A planned extension, not yet implemented, lets a seller gate by attribute instead of by address: the buyer proves with [ZKPassport](https://ethereum.org/developers/tools/zkpassport/) a fact the seller requires, such as age or country, from their passport and without revealing it. ZKPassport can also prove that a trader on either side is a unique person, which makes the protocol resistant to Sybil attacks: one person cannot split into many addresses to escape the reputation limit.

## 6. Wallets, accounts and the walkaway test

A system that holds no one's money still fails if its operator can switch it off. Reputation-based limits bound a buyer's exposure, expired locks return to the seller, and the front end is content-addressed, so those parts keep working if the operator walks away. This section states what a user depends on, and what they do not.

Two kinds of account use the protocol. A plain wallet, injected or connected over WalletConnect, signs its own transactions. A smart account follows the ERC-4337 standard (a Kernel account, EntryPoint v0.7, a bundler that submits user operations, and a paymaster that lets gas be paid in any token and subsidize fresh accounts), with a passkey as its signer, so a user can hold tokens with nothing but the credential their device already has. Email and social login run through a signer the project built, replacing a third-party service that tracked users and carried licensing terms; the key ⟨is held client-side, with recovery through ⟨mechanism⟩⟩, so the account remains self-custodial. A sweep path lets any user move everything out of a smart account to an address of their choice in one transaction, so no dependency in the smart-account path can trap funds.

The front end is a content-addressed bundle. Each release is built and hashed, pinned on the project's own IPFS node and on a pinning service, and published under an IPNS name, a DNSLink record on the project's domain, and the content hash of the ENS name p2pix.eth. The application runs from any IPFS gateway, or from a local node, with no server of the project's in the path; the per-release content identifiers are listed in the application itself. The project collects no telemetry. Deposit, lock, expiry and withdrawal can also be called on the contract from any wallet, without the application; a release still needs a proof issued to the protocol's prover. Self-custody is not anonymity: addresses, amounts and the seller's Pix key are public on chain, and in stage 1 the project's bank account sees each payment (section 4).

The walkaway test asks what still works if the operator disappears. The answer today is honest and incomplete:

| Property | Today |
| --- | --- |
| Self-custody of tokens | yes |
| Zero telemetry | yes |
| Front end runs without the project's servers | yes |
| Verifiable data layer (indexing anyone can rebuild) | no |
| Reproducible, signed releases | no |
| Trades continue if the attestor is unavailable | no |
| Fiat leg without the project's bank account | no |

The last two rows are the subject of sections 4 and 13: a multi-member attestor set, and payment initiation in place of the project's merchant account. The two rows above them are gate 8 of section 13.

## 7. Related systems

The closest relative is ZKP2P, now [Peer](https://docs.peer.xyz/blog/zkp2p-is-now-peer), which also proves a fiat payment by attesting what an authenticated HTTPS session returned. Its second version proved payments from the buyer's own session in Venmo, Revolut or Wise, through a browser extension and proxy-mode zkTLS with a single notary; its [third version](https://docs.peer.xyz/blog/intro-zkp2p-v3) moved verification into a trusted execution environment that issues a signed attestation, checked against a witness set. The difference from p2pix is what is attested and over which rail. ZKP2P proves the payer's view of a private application; p2pix attests the bank's record over a public rail. Payer-side proof needs no agreement with the platform, and is exposed to everything a consumer application does to resist automation; a documented bank API is stable, and is specific to the bank that offers it. ZKP2P lists no Pix and no Brazilian real.

[Unigox](https://partners.circle.com/partner/unigox) is a newer relative: a non-custodial peer-to-peer on- and off-ramp that settles trades through on-chain escrow and verifies the fiat payment with zkTLS. In the flow it [announced with vlayer](https://vlayer.xyz/blog/unigox-integrates-vlayer-web-proofs-to-enable-trustless-crypto-fiat-p2p-settlement) in March 2026, the buyer logs into their own bank inside the application after paying, and a vlayer web proof of that session releases the escrow. vlayer's notary is built on TLSNotary and [runs inside Intel TDX](https://vlayer.xyz/blog/how-vlayer-uses-intel-tdx-to-power-vouch-verification), a trusted execution environment. Like ZKP2P, Unigox proves the payer's view of their own bank session, with the same trade-off against a documented bank API.

[p2p.me](https://mintlify.wiki/p2pdotme/docs/whitepaper/system-overview) is live on Pix and is the closest comparable by market. Its verification is not cryptographic: the merchant confirms receipt, and disputes are settled by an administrator reviewing bank-notification screenshots; zero-knowledge proofs are used for identity tiers, not for payments. Binance's peer-to-peer market works the same way with a larger operator. Both are the design p2pix's escrow-plus-proof replaces.

Ether.fi is comparable on one point: it offers a self-custodial banking experience. Its fiat edge is conventional, a card programme run by a licensed partner over a card network and an issuing bank. p2pix is an escrow contract: it never holds the user's money, the contract acts on the user's behalf, and only a valid proof releases a trade. There is no custodian in the token leg, and once the fiat leg runs through payment initiation there is no centralized fiat chokepoint either.

The systems sort by one question, who can lie about the fiat leg:

| System | Rail | Who can lie about the fiat leg | Proof |
| --- | --- | --- | --- |
| Centralized exchange | Pix, bank transfer | The exchange | None; it holds both legs |
| Binance P2P, p2p.me | Pix and others | The seller, then the operator's dispute desk | Confirmation and screenshots |
| ZKP2P / Peer | Venmo, Revolut, Wise and others; no Pix | A single notary (v2); a TEE witness set (v3) | zkTLS of the payer's session; TEE attestation |
| Unigox | Local bank transfers | vlayer's notary (TEE); the payer's bank | zkTLS of the payer's bank session |
| p2pix, stage 1 | Pix | The attestor set; the bank's API | zkTLS of the bank's record |
| p2pix, stage 2 | Pix | The Banco Central | The settlement operator's own attestation |

## 8. The same proof, beyond exchange

![the attestation pipeline · three sources, one instrument, three uses](white-paper/figure-6.png)

***Figure 6.* The instrument that releases an escrow is the same one that lets a user prove a credit history or an identity attribute from the institution that holds it.**

The release path of section 4 is a general instrument: a URL template, a set of values resolved from the response, and an accepted set of attestors. Nothing in it is specific to payments. Pointed at a credit bureau, it attests a score; pointed at a bank, a statement or a repayment history; pointed at a government identity service, a verified attribute. In each case the user proves, from the institution that already holds the record, a claim an on-chain contract can act on, without the institution's cooperation and without handing the record to anyone.

The case that matters for a bank built on this proof is credit. A user who proves, from the institutions that hold the records, that they have never defaulted and have repaid several large loans can be underwritten for an uncollateralized loan by a contract, fully on chain. That is possible with the primitives in this paper. It has been built elsewhere: [3Jane](https://www.theblock.co/post/356872/paradigm-leads-5-million-seed-round-in-crypto-credit-startup-3jane) underwrites unsecured dollar credit lines from zkTLS-attested credit scores in the United States. No Brazilian source has yet been attested anywhere. Two things stay true: the proof imports a history, it does not replace underwriting; and enforcing an unsecured loan still happens off chain.

That is the direction of p2pix: a self-custodial bank in which entry and exit run over public rails and every claim about a user comes from the institution that holds it, attested rather than reported. Payments belong to it too: a token holder could point a deposit at a merchant's Pix QR code, so a buyer pays it and the merchant receives reais. The stage 1 proof cannot cover a charge issued by someone else (section 4); payment initiation or the central bank's identifier could (gates 4 and 6). This paper sets no dates for it.

## 9. Governance: P2PIX DAO LLC

![the organization · the company, the developer, the subsidiary and the contracts](white-paper/figure-7.png)

***Figure 7.* The entity governs the protocol's parameters until it is ossified and made as an immutable contract, it also owns the future payment-initiation subsidiary; it never holds a user's tokens or reais.**

The protocol is governed by p2pix DAO LLC, a non-profit decentralized autonomous organization limited liability company formed in the Republic of the Marshall Islands under its DAO Act of 2022, with the purpose of developing p2pix as a trustless peer-to-peer means of exchanging fiat for tokens, without the aim of profit. Membership in the company confers rights of voting and participation only. Under Marshall Islands law a membership interest in a non-profit DAO LLC is a voting or governance right and not an ownership or financial right, and the company's operating agreement provides that no part of its income or assets may inure to any member.

Membership units are sold to persons outside the United States under Regulation S and recorded on the MetaLeX protocol as ledger entries with a fungible ERC-20 form; the company may migrate the register to a native ERC-20 implementation when one is available. Units in their fungible form are transferable to any holder who is not a restricted person; only one holder reaching 25% of the voting token units is identified in the company's annual beneficial-ownership report, as the law requires.

At formation the units are held 70% by doiim, 20% by Futarchy and 10% by the members admitted in the public round. One unit carries one vote. doiim therefore decides every vote at the outset, and this paper says so: *decentralized* describes how the protocol runs, not who controls the company today. The target is a system that will dilute itself so that no person or group controls it, with no holder at or above 20% of the tokens outside the DAO, which does not own itself: the CLARITY test, after the 20% ownership limit that the [CLARITY Act](https://www.everycrsreport.com/reports/IN12583.html) sets on the issuer and insiders of a mature blockchain system. The United States House of Representatives passed that bill in July 2025; it [stalled in the Senate](https://www.orrick.com/en/Insights/2026/10/The-CLARITY-Act-Stalls-in-the-Senate-Whats-Next-for-Digital-Asset-Regulation) in September 2026 and is not law, so the test is this paper's benchmark, not a legal status. Section 13 states how this will play out.

The company governs, on chain: the set of accepted attestors and signers, the list of allowed tokens, the lock duration, the reputation curve, the trusted forwarders, and the treasury. This governance ends: once the parameters have passed from the deployer's key to on-chain governance behind a timelock, the contract is ossified, with the admin keys removed and every parameter immutable. Only that contract is called v1; any later change, the bank's URL or the attestor set included, is a new deployment, v2. doiim develops the software under agreement with the company; Futarchy's role is as an advisor. The company intends to form a Brazilian subsidiary to be authorised as a payment-initiation provider, so that the fiat leg of section 4 runs through an entity the Banco Central supervises and p2pix is one of several providers rather than a dependency on one bank. Registration, an annual beneficial-ownership report and sanctions screening are the company's recurring duties in the Marshall Islands.

The company's long-term path is stated as a commitment and not a promise. Revenue accrues to the treasury and is spent on the purpose; the company distributes nothing. Once the protocol meets the decentralization test above, and the token holders have voted on the company's legal form (dissolving it, as the Maker Foundation dissolved in 2021 after handing its assets to MakerDAO, or adopting a form such as the Wyoming decentralized unincorporated nonprofit association that Uniswap governance adopted in 2025), the holders may vote to route protocol value at the protocol level, as Ethereum's fee mechanism does for ETH. Whether that happens, and in what form, is a decision for the holders at that time under the law in force then.

## 10. Token design

![gas mining · fee, DAO, mint and the four shares](white-paper/figure-8.png)

***Figure 8.* The fee is a fixed 10% of gas, paid in ETH, and all of it goes to the DAO; tokens worth a tenth of it, priced in ETH at US$5,000, are minted on top and split four ways.**

There is one token, ⟨TICKER⟩, and it is the fungible form of a membership unit in p2pix DAO LLC. It carries a vote and the rights of participation described in section 9, and no economic right: no dividend, no revenue share, no redemption and no return of the contribution paid for it. It is used only for governance. It is not part of the trust model: the escrow works without it. It is bought in the public round by a non-refundable contribution, and it is earned afterwards through the protocol's own use, as follows.

### Gas mining

When the protocol fee is activated, every transaction on the protocol pays a fee equal to 10% of the gas it spends, charged in the chain's native token however the user paid for gas. The fee is deliberately fixed and small, fractions of a cent on Arbitrum, and not a share of the trade: the protocol is meant to be as cheap as possible and to earn on volume. All of each fee goes to the DAO.

On top of it, ⟨TICKER⟩ worth 10% of the fee, one percent of the gas spent, is minted; the mint is not taken out of the fee. There is no oracle; everything is counted in ETH. The public round's contribution per unit is converted once, at a fixed US$5,000 per ETH, ETH's all-time high, rounded. Every mint is priced at that amount of ETH per unit, so issuance is always worth 10% of fee revenue at that price, computed on chain.

| Holder at formation | Units | Share |
| --- | --- | --- |
| doiim | 700,000,000 | 70% |
| Futarchy | 200,000,000 | 20% |
| Public round | 100,000,000 | 10% |
| Total authorised | 1,000,000,000 | 100% |

Each mint is split four ways, 25% each: to the fee payers of the period, pro rata to the fees they paid; to the DAO; to the developers building the protocol, as compensation for their work; and to all existing holders, the DAO among them, pro rata to their holdings, as anti-dilution of their voting weight.

A worked example at Arbitrum prices, with ETH at the US$5,000 benchmark: a release that spends ⟨US$0.02⟩ of gas pays a fee of ⟨US$0.002⟩, all of which accrues to the DAO, and ⟨US$0.0002⟩ worth of ⟨TICKER⟩ is minted on top and split. At ⟨N⟩ transactions a day the DAO accrues ⟨X⟩ a year and issuance is ⟨Y⟩ tokens a year against a supply of 1,000,000,000.

Gas mining is not launch functionality. At launch the protocol charges no fee and mints nothing; activation follows the gates in section 13. Until the vote that activates it, the parameters in this section are a proposal and may be revised.

| At the public round's price | Units | US$ | ETH at US$5,000 |
| --- | --- | --- | --- |
| Sold in the round | 100,000,000 | 5,000,000 | 1,000 |
| One unit | 1 | 0.05 | 0.00001 |
| All units (valuation implied) | 1,000,000,000 | 50,000,000 | 10,000 |
| Minted per 1,000 ETH of fees | 10,000,000 | 500,000 | 100 |

### The issuance rule

The public round sets the unit: US$5,000,000 at the US$5,000 benchmark is 1,000 ETH. Each time the protocol collects another 1,000 ETH in fees, an issuance round, it mints 10,000,000 new tokens, 1% of the initial supply: 1.01 billion after the first round.

US$5,000 is the benchmark because it is ETH's all-time high, rounded (about US$4,950, [August 2025](https://247wallst.com/investing/2026/05/30/can-ethereum-still-reach-4950-again/)). An issuance round stays fixed at 1,000 ETH whatever ETH trades at, so the price of ETH changes only what a round is worth in dollars: US$5 million of fees at the benchmark, US$2.3 million at the US$2,293 of 3 November 2026 ([The Block](https://www.theblock.co/price-converter/eth-to-usd)).

A transaction's fee is charged in ETH and follows from the gas it spends. Its dollar value at the market price of ETH is:

<math display="block"><msub><mtext>fee</mtext><mtext>USD</mtext></msub><mo>=</mo><mtext>gas used</mtext><mo>×</mo><msub><mtext>gas price</mtext><mtext>gwei</mtext></msub><mo>×</mo><mn>0.10</mn><mo>×</mo><msub><mi>P</mi><mtext>ETH</mtext></msub><mo>×</mo><msup><mn>10</mn><mrow><mo>−</mo><mn>9</mn></mrow></msup></math>

Spread over each fee, the rule mints tokens worth 10% of the fee at the public round's price, 0.00001 ETH a token. That is 10,000 tokens per ETH of fees, one token per 100,000 gwei; a gwei is a billionth of an ETH. Since the fee is 10% of the gas, the mint is worth 1% of the gas spent.

In gwei the rate does not depend on the price of ETH:

<math display="block"><mtext>tokens minted</mtext><mo>=</mo><mfrac><mrow><mn>0.10</mn><mo>×</mo><msub><mtext>fee</mtext><mtext>gwei</mtext></msub><mo>×</mo><msup><mn>10</mn><mrow><mo>−</mo><mn>9</mn></mrow></msup></mrow><mn>0.00001</mn></mfrac><mo>=</mo><mfrac><msub><mtext>fee</mtext><mtext>gwei</mtext></msub><mn>100,000</mn></mfrac></math>

The chain, for one transaction on Ethereum mainnet on 3 November 2026 and for a whole issuance round:

| Step | Rule | One mainnet transaction | One issuance round |
| --- | --- | --- | --- |
| Gas spent | 300,000 gas at 0.144 gwei ([Etherscan](https://etherscan.io/gastracker)) | 43,200 gwei, about ten cents | 10,000 ETH |
| Fee, all to the DAO | 10% of the gas | 4,320 gwei, about one cent | 1,000 ETH |
| Value minted | 10% of the fee, so 1% of the gas | 432 gwei | 100 ETH |
| Tokens minted | 0.00001 ETH (10,000 gwei) per token | 0.0432 tokens | 10,000,000 tokens, 1% of the initial supply |

A token therefore takes about 23 such transactions. An issuance round, US$2.3 million of fees at the price of 3 November, takes about 230 million of them at that one-cent fee, 23 million at ten cents and 4.6 million at fifty cents. A year earlier mainnet gas averaged 1.38 gwei ([CoinLedger](https://coinledger.io/research/ethereum-transaction-fees-and-gas-prices-trends-and-insights), November 2025), about ten times as much, which would make the same fee about ten cents.

### Who receives each mint

Each issuance round's 10,000,000 tokens are split four ways: 2,500,000 tokens each, worth 25 ETH at the public round's price, US$125,000 at the benchmark.

| Recipient | Tokens per round | What it amounts to |
| --- | --- | --- |
| Fee payers, pro rata to the fees they paid | 2,500,000 | 2.5% of each fee returned in tokens |
| The DAO | 2,500,000 | US$125,000 in tokens, on top of all the fees in ETH |
| Developers | 2,500,000 | US$125,000 of pay in tokens |
| Existing holders, pro rata | 2,500,000 | Anti-dilution: holders receive a quarter of the 1% minted, so the first round dilutes them by 0.74% instead of 0.99% |

The amount per round is fixed, not a percentage of the supply at the time, so each round dilutes less than the one before.

### Dilution over time

![dilution by cumulative fees · 1,000 rounds of 1,000 ETH, in steps of 25](white-paper/figure-9.png)

***Figure 9.* Fees dilute the founders: doiim falls below 20% of the tokens outside the DAO after 700,000 ETH of fees if it takes none of the developers' quarter, and never if it takes all of it.**

If the developers' quarter goes to someone other than doiim, doiim falls below the 20% line of the CLARITY test (section 9) after 700 issuance rounds: 700,000 ETH of fees, US$3.5 billion at the benchmark and about US$1.6 billion at US$2,293, with 8 billion tokens then in existence, 5.9 billion of them outside the DAO. At the one-cent mainnet fee above, that is about 160 billion transactions.

If doiim takes the whole developers' quarter, its share never crosses: it is 55% after 1,000,000 ETH of fees (US$5 billion at the benchmark) and tends to half of the tokens outside the DAO. Futarchy, at exactly 20% today, drops under the line with the first round.

As one developer among several, doiim still passes the line, only later, while its cut of the developers' quarter stays under 40%. Counting its cut and its pro-rata part of the holders' quarter, its share levels off at half its cut.

| doiim's cut of the developers' quarter | Fees before it falls below 20% (US$ at the benchmark) | Share in the limit |
| --- | --- | --- |
| None | 700,000 ETH (US$3.5 billion) | 0% |
| A quarter | 2.35 million ETH (US$11.8 billion) | 12.5% |
| A third | 6.64 million ETH (US$33.2 billion) | 16.7% |
| 40% | Never | 20% |
| Half or more | Never | 25% to 50% |

doiim intends to be one developer among several; how the quarter is divided is not yet decided, and it sets when gate 7 of section 13 can open.

Fee payers and developers receive the same amount every round, so their lines coincide; each group passes 20% of the tokens outside the DAO after about 150,000 ETH of fees, but each is many holders. The DAO receives the same amount too; its tokens, about a quarter of all tokens after 700,000 ETH of fees and tending to a third, count toward no holder's 20%.

doiim and Futarchy together stay above 10% of all tokens across this range: with none of the developers' quarter their combined share falls below 10% after about 1.78 million ETH of fees (US$8.9 billion at the benchmark), and with 30% or more of it, never.

The units are offered only outside the United States to persons who are not U.S. persons, in reliance on Regulation S, and are not offered in jurisdictions where the offer would be unlawful. Nothing in this paper is an offer to sell or a solicitation to buy, nor investment advice. The units confer no expectation of profit, and the company makes no representation about the price or liquidity of ⟨TICKER⟩. It will be conducted onchain through Metalex

Once doiim falls below the 20% line of the CLARITY test, and if the law or a similar one is in force by then, p2pix could qualify as a mature blockchain system. The head of the SEC's Division of Corporation Finance took a similar view of Ether in [2018](https://www.sec.gov/newsroom/speeches-statements/speech-hinman-061418): its network was sufficiently decentralized that current sales of Ether were not securities transactions. The SEC's chair [agreed](https://www.coincenter.org/app/uploads/2020/05/clayton-token-response.pdf) with that reasoning in 2019. The holders could then vote to dissolve the LLC and decide what becomes of the DAO's assets. The intent is to run the project as an endowment: the DAO stakes the ETH it holds and spends only the staking yield, so its net asset value (NAV) per token keeps growing over the long term. [TheDAO Security Fund](https://decrypt.co/356404/ethereum-crisis-reborn-220-million-security-fund) is run the same way with the ETH left from The DAO of 2016: it stakes that ETH and funds Ethereum security from the rewards. Like p2pix, it is a [Marshall Islands DAO LLC](https://docs.midao.org/rmi-dao-llc-case-studies-and-examples).

### Negative maker fee

![fee sharing · the DAO's fee split in thirds](white-paper/figure-10.png)

***Figure 10.* Every fee goes to the DAO; once a later vote activates the negative maker fee, the DAO keeps a third and pays a third each to liquidity providers and payment initiators.**

Every transaction on p2pix pays the protocol fee, 10% of its gas, and the DAO receives all of it. A later vote activates the negative maker fee. From then on, the DAO keeps one third of what it receives and pays one third to the liquidity providers, the sellers whose tokens are traded through the escrow. The last third goes to the payment initiators that start the buyers' Pix. Makers thus earn a share of the fees their liquidity generates.

Each share is paid in ETH, pro rata to the fees generated by each maker's deposits and by the trades each initiator starts. These are payments for providing liquidity and initiating payments, not distributions to ⟨TICKER⟩ holders, and the mint stays tied to the whole fee.

## 11. Risks and limitations

Each risk below is one the design accepts today, with what bounds it and what removes it.

| Risk | What bounds it today | What removes it |
| --- | --- | --- |
| A single attestor; trades halt if it is unavailable | Release is permissionless, so any valid attestation releases; expired locks return to the seller | A threshold of attestors in MPC mode running in trusted execution environments (section 13) |
| An attestor attests a fabricated session (proxy-mode interception, or collusion) | The attested URL, five resolved values and the lock binding are checked on chain; one attestor is a known party | The same multi-party attestor set; a central-bank attestation in stage 2 |
| A TEE's own vulnerabilities | Attestations are still bound to the bank's record and the lock | Several TEE vendors in the set; a central-bank attestation |
| A payment is reversed after release (Pix refund mechanism) | The one-hour freshness window and the settled-amount check; the reputation limit bounds exposure | Cannot be removed by the protocol; disclosed to sellers |
| Dependence on one bank's API | The URL template and resolved values are governance parameters | Other initiators' APIs, and the project's own subsidiary as one |
| Governance concentration | Stated openly: doiim decides every vote at the outset | The decentralization gates in section 13 |
| Users' tax duties | Stated in section 12 | Cannot be removed by the protocol |
| The stablecoin's issuer: backing, redemption and any power to freeze balances | Only allow-listed tokens are escrowed; each side chooses the token it trades | Cannot be removed by the protocol |

## 12. Regulatory and tax notes, Brazil

Since 2 February 2026 Brazil regulates virtual-asset service providers under Law 14,478 of 2022 and Resolutions 519, 520 and 521 of the Banco Central, which license three categories of provider, require a Brazilian company with headquarters and administration in Brazil, set minimum capital, and bring the purchase, sale and transfer of fiat-referenced stablecoins into the foreign-exchange market. The rules are addressed to authorised entities acting for clients. They do not expressly address protocols of the kind this paper describes.

p2pix is designed as non-custodial, operator-less software. The company mints no stablecoin; the stablecoins that settle the Pix leg are issued by their own licensed issuers and used by users peer to peer; no party performs an exchange on another's behalf; and the reais move between the buyer's and the seller's own accounts. The company's position is that the rules above do not apply to the protocol. The company does not represent that it is exempt from, or compliant with, those rules; it is obtaining legal advice, and it will adapt the protocol, including geographic or asset restrictions, as the Banco Central's treatment of decentralized protocols becomes clear. Where the company itself touches the fiat leg, it intends to do so through a Brazilian subsidiary authorised as a payment-initiation provider, an entity the Banco Central supervises.

The central bank discontinued its distributed-ledger pilot for a digital real in November 2025 and has announced no launch date or technology. p2pix makes no claim of integration with it; if the central bank deploys a tokenized-settlement layer, the escrow could settle its fiat leg in it. A central-bank-provided payment identifier, the second stage of section 4, becomes possible once the request in [bacen/pix-api #61](https://github.com/bacen/pix-api/issues/61) is implemented.

Brazilian residents are responsible for their own tax compliance. An individual whose crypto sales total R$35,000 or less in a month owes no capital-gains tax on them; gains above that are taxed at 15% to 22.5%. Since 1 July 2026 an individual files a monthly declaration of crypto operations when their peer-to-peer, decentralized or foreign-platform operations exceed R$35,000 in a month, and crypto holdings above R$5,000 per asset type are declared in the annual income-tax return. Nothing in this section is legal or tax advice.

## 13. Roadmap

![roadmap · seven gates and the condition that opens each](white-paper/figure-11.png)

***Figure 11.* Each step opens on a condition the reader can check, not on a date.**

The roadmap is a sequence of gates, not dates. Each gate names the condition that opens it.

1. **Mainnet.** The proof contracts are audited, and the attestor set has more than one member, in MPC mode, with at least one attestor running in a trusted execution environment. Then the zkTLS release path is deployed on Ethereum mainnet and Arbitrum One, with Banco do Brasil's API as the first attested source.
2. **Attestor governance.** The accepted attestor set, the attested URL template and the resolved-value parameters are moved from the deployer to the company's on-chain governance.
3. **Membership round.** The public round of membership units runs on Ethereum through the MetaLeX protocol, outside the United States under Regulation S.
4. **Payment initiation.** The Brazilian subsidiary is authorised as a payment-initiation provider; the fiat leg moves to initiation and reais stop passing through any account of the project's. Other initiators' APIs are added as attested sources as they become available.
5. **Gas mining.** The protocol fee and token issuance of section 10 are activated by vote.
6. **Central-bank attestation.** The day the Banco Central issues a verifiable payment identifier, it is added as a signer and the attestor leaves the trust base.
7. **Decentralization and legal form.** When no holder is at or above 20% of the units outside the DAO, the attestor set has several independent operators, and every protocol parameter is under governance, the holders vote on the company's legal form and on whether, and how, protocol value is routed at the protocol level.
8. **Verifiable builds and data.** Releases are reproducible and signed, and anyone can rebuild the data layer (section 6).
9. **Ossification.** ⟨Condition to be decided.⟩ The admin keys are removed and every parameter becomes immutable; that contract is v1, and any later change ships as v2.

Integration with a central-bank digital real is not on this list; it becomes a gate only if the central bank deploys one.

## 14. Conclusion

We have proposed a way to exchange reais for tokens without any party that can freeze or lie about the fiat leg. A seller deposits tokens; a buyer locks some and pays the seller over Pix, a rail the central bank operates and that currently issues no proof of its own; the lock is released by an attestation, verifiable on chain, that the bank's own record shows the payment settled. The contract holds tokens and never money, release is permissionless and always pays the buyer, every proof is accepted once, and an expired lock returns to the seller. Today the attestation comes from one attestor over Banco do Brasil's API; the design replaces it with a threshold of attestors in trusted hardware, moves the fiat leg to payment initiation and keeps a slot open for the day the central bank attests its own transactions. The same proof, pointed at other records, is what a self-custodial bank is made of. The contracts, the front end and the proof pipeline are open source; readers are invited to run the application and review the code.

## References

1. S. Nakamoto, [Bitcoin: A Peer-to-Peer Electronic Cash System](https://bitcoin.org/bitcoin.pdf), 2008.
2. Banco Central do Brasil, [Relatório Anual do SPI 2025](https://www.bcb.gov.br/content/estabilidadefinanceira/relatorios_SPI/relatorio_anual_spi_2025.pdf), 2026.
3. Banco Central do Brasil, [bacen/pix-api, issue #61: Identificador ou código de autenticidade de pagamento](https://github.com/bacen/pix-api/issues/61), 2020.
4. Banco Central do Brasil, [Fórum Pix, plenária de 26 de março de 2026](https://www.bcb.gov.br/content/estabilidadefinanceira/pix/Forum_Pix_Plenaria/20260326-Forum_Pix.pdf).
5. Agência Brasil, [Pix ultrapassa 1 bilhão de chaves cadastradas](https://agenciabrasil.ebc.com.br/economia/noticia/2026-10/pix-ultrapassa-1-bilhao-de-chaves-cadastradas-no-brasil), 9 October 2026.
6. TradeMap, [Banco do Brasil lucra R$ 3,9 bilhões no 2T26 com inadimplência em 5,61%](https://trademap.com.br/noticias/news-8201683), 19 August 2026.
7. Caixa Econômica Federal, [Lucro líquido recorrente de R$ 3,9 bilhões no 2T26](https://www.prnewswire.com/br/comunicados-para-a-imprensa/caixa-economica-federal-lucro-liquido-recorrente-de-r-3-9-bilhoes-no-2t26--crescimento-de-5-9-em-12-meses-302861070.html), 26 August 2026.
8. Primus Labs, [Primus network: technical introduction](https://docs.primuslabs.xyz/primus-network/tech-intro) and [network-contracts](https://github.com/primus-labs/network-contracts).
9. TLSNotary, [Proxy mode](https://tlsnotary.org/blog/2026/04/22/proxy-mode), 22 April 2026.
10. Reclaim Protocol, [The ZK in zkTLS](https://blog.reclaimprotocol.org/posts/zk-in-zktls), 2024.
11. F. Zhang et al., DECO: Liberating Web Data Using Decentralized Oracles for TLS, ACM CCS 2020.
12. Peer (ZKP2P), [Introducing ZKP2P V3](https://docs.peer.xyz/blog/intro-zkp2p-v3), 2025, and [V3 deployments](https://docs.peer.xyz/protocol/v3/v3-deployments), 2026.
13. p2p.me, [Whitepaper: system overview](https://mintlify.wiki/p2pdotme/docs/whitepaper/system-overview).
14. Circle, [Partner profile: Unigox](https://partners.circle.com/partner/unigox).
15. vlayer, [Unigox integrates vlayer Web Proofs to enable trustless crypto–fiat P2P settlement](https://vlayer.xyz/blog/unigox-integrates-vlayer-web-proofs-to-enable-trustless-crypto-fiat-p2p-settlement), 31 March 2026, and [How vlayer uses Intel TDX to power vouch verification](https://vlayer.xyz/blog/how-vlayer-uses-intel-tdx-to-power-vouch-verification), 3 August 2026.
16. CoW Protocol, [documentation](https://docs.cow.fi/).
17. Lei nº 14.478, de 21 de dezembro de 2022; Resoluções BCB nº 519, 520 e 521, de 10 de novembro de 2025.
18. Republic of the Marshall Islands, Decentralized Autonomous Organization Act 2022 and [Amendment Act 2023](https://pacliirms.austlii.edu.au/mh/legis/num_act/daoa2023pl832023585.pdf); MIDAO, [Non-profit vs. for-profit DAO LLCs](https://docs.midao.org/dao-llc-structuring/non-profit-vs.-for-profit).
19. MetaLeX, [The MetaLeX securities tokenization protocol](https://metalex.substack.com/p/the-metalex-securities-tokenization) and [cyberRAISE](https://docs.metalex.tech/using-the-apps/cyberraise.md).
20. Congressional Research Service, [Crypto legislation: an overview of H.R. 3633, the CLARITY Act](https://www.everycrsreport.com/reports/IN12583.html), 2025.
21. Chainalysis, [Latin America crypto adoption 2026](https://www.chainalysis.com/blog/latin-america-crypto-adoption-2026/), September 2026.
22. doiim, [p2pix-smart-contracts](https://github.com/doiim/p2pix-smart-contracts) and [p2pix-front-end](https://github.com/doiim/p2pix-front-end), with the commit hashes and content identifiers of the release this edition describes: ⟨to be filled at publication⟩.
23. F. Vogelsteller and V. Buterin, [ERC-20: Token Standard](https://eips.ethereum.org/EIPS/eip-20), 2015.
24. V. Buterin et al., [ERC-4337: Account Abstraction Using Alt Mempool](https://eips.ethereum.org/EIPS/eip-4337), 2021.
25. LIFT Learning (Banco Central do Brasil and Fenasbac), [p2pix front end](https://github.com/liftlearning/P2Pix-Front-End), 2022–2023.
