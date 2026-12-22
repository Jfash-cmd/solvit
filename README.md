# Solvit

**When it's paid, it's released. No release button.**

Solvit is for people selling NOID peer to peer. The seller locks NOID in a Parano1d contract. When the buyer's naira arrives, a watcher moves the NOID into a short safety hold, and then the buyer collects it. The seller never has to press "release", so they can't press it by mistake.

## Run it

You need Node.js 26. There are no packages to install.

**Practice, no NOID.** A pretend node with fast blocks:

```
npm run practice
```

Open http://localhost:4191/app.html

**Real NOID on Parano1d mainnet.** You need two synced Parano1d nodes with separate test wallets: the seller and buyer on port 9601 (three addresses, NOID on the first), and the watcher on port 9611.

```
npm start
```

Open http://localhost:4190/app.html. Buttons on this page spend real NOID from the test wallet, so never use a wallet you care about. For the demo, one test wallet plays both seller and buyer, sales are limited to 0.2 to 1 NOID, and the check after a freeze lasts 10 minutes.

Tests, which use no NOID: `npm test`

Opening `ui/index.html` from any web server shows the same screens with sample data and no service behind them.

## Where things are

| Path | What it is |
|---|---|
| `engine/contracts.mjs` | Builds the three linked contracts |
| `engine/watcher.mjs`, `engine/rules.mjs` | The watcher and its decisions |
| `engine/bank.mjs` | Demo Bank |
| `engine/app.mjs` | Local service that runs everything and serves the screens |
| `engine/fake-node.mjs` | Pretend node for practice and tests |
| `ui/` | Website, app and Demo Bank screens |
| `docs/contract-test.md` | Mainnet test results, with every transaction |

## How it works

| Contract | Before its deadline | From its deadline on |
|---|---|---|
| **Lock** | The watcher moves the NOID to Hold | The seller can take it back |
| **Hold** | The seller can freeze, which moves it to Recheck | The buyer can collect |
| **Recheck** | The watcher can pay the buyer if the money is in the account | The seller can take it back |

The watcher is an off-chain Node.js service. It reads the bank's signed messages, matches the trade code and exact amount, and signs the transaction. The contracts fix every destination when the sale is created, and the watcher is never one of them.

## What is real and what is simulated

- **Real:** the contracts, the watcher and the NOID, on Parano1d mainnet.
- **Naira amounts:** filled in from the live market price: SafeTrade's NOID/USDT price through the [Noidium](https://noidium.com) API, times the USDT price in naira from CoinGecko. Powered by Noidium.
- **Simulated:** the bank. Demo Bank is our own test service, and no real naira moves.

## Known limits, and how we would fix them

We would rather you hear these from us. **None of the fixes below are built yet.**

| Limit | What can go wrong | How we would fix it |
|---|---|---|
| **One watcher is trusted to tell the truth** | It can't send NOID to itself. But it could report a false payment, and if the seller freezes, the same watcher does the second check | Give the second check to a different, independent watcher. Later, require several watchers to agree |
| **The watcher can go offline or stay silent** | The buyer pays, the NOID doesn't move, and the seller can take it back after the deadline | After the first deadline, give a backup watcher a short window before the seller can take the NOID back |
| **The bank can be hacked** | The hold helps only if the seller checks their account and freezes in time. If the account records are changed too, the second check can also be fooled | Longer holds for larger sales, and reading the account through a second, independent route where one exists |
| **A payment can be reversed later** | After the buyer collects, the NOID can't be recovered | Match the hold to how long that payment type can be reversed |
| **Real banks are not connected** | Solvit works only with Demo Bank today | Connect a licensed account-data provider, with the seller's permission |
| **The hold ends at a fixed time** | Deadlines are block numbers set when the sale is created, so paying early doesn't mean collecting early | Offer shorter payment windows |

## What we have tested

- All four outcomes on Parano1d mainnet with real NOID: honest sale, never paid, false payment then freeze, and freeze after a real payment.
- Seven attempts by the wrong person or at the wrong time. All were refused by our own node before sending. We have not tried sending an invalid call straight to the network from a modified wallet.
- One full sale on mainnet with the real watcher: it matched a Demo Bank payment and moved real NOID into the hold without anyone pressing release, and the buyer collected it.
- One full sale on mainnet made through the app and Demo Bank screens.
- Twenty-seven automated tests of the watcher and the app's service against a pretend node, including wrong amounts, reversed payments, restarts, double clicks and attempts to confuse the watcher.

## Work done before the hackathon build period

The website, app, contracts, Demo Bank service and first watcher were made in December 2026, before the build period opened on January 1, 2027. They were made with help from an AI coding assistant.
