# Solvit

[![CI](https://github.com/Jfash-cmd/solvit/actions/workflows/ci.yml/badge.svg)](https://github.com/Jfash-cmd/solvit/actions/workflows/ci.yml)
[![network](https://img.shields.io/badge/Parano1d-mainnet-000000)](#proof-on-mainnet)
[![sales](https://img.shields.io/badge/mainnet%20test%20sales%20verified-7%20of%207-5b84b8)](#check-it-yourself)
[![licence](https://img.shields.io/badge/licence-MIT-84888b)](LICENSE)

**When it's paid, it's released. No release button.**

Solvit is for people selling NOID peer to peer. The seller locks NOID in a Parano1d contract. When the buyer's naira arrives, a watcher moves the NOID into a safety hold, and then the buyer collects it. If the money never comes, the seller takes the NOID back.

The seller never presses "release", so they can't press it by mistake.

> **Why it exists.** I was selling crypto while talking with friends, and I almost released it before the money had arrived. Escrow would not have saved me, because escrow only protects you until you press the button. So Solvit takes the button away.

![Solvit's website: sell NOID without a release button](docs/images/landing.png)
*The website. The dashboard in this picture shows **sample data**, not real trades or a real balance.*

**[Open the website](https://jfash-cmd.github.io/solvit/)** · **[Try the app](https://jfash-cmd.github.io/solvit/app.html)** (sample data) · [What Solvit does](#what-solvit-does) · [Proof on mainnet](#proof-on-mainnet) · [Check it yourself](#check-it-yourself) · [How it works](#how-it-works) · [Problems we know about](#problems-we-know-about-and-how-we-would-solve-them) · [Run it](#run-it)

## What Solvit does

- **Releases without a button.** A matching payment moves the NOID. The seller only acts if something is wrong.
- **Gives the seller time to check.** The buyer can't collect until the safety hold ends. If the money isn't in the account, the seller taps Freeze.
- **Stops a seller cheating with Freeze.** Freezing doesn't return the NOID. It starts a second check, and if the money is found, the buyer is paid.
- **Limits the watcher.** Its key can make two moves only: Lock to Hold, and Recheck to buyer. It can never send NOID to itself.
- **Fixes every destination in advance.** The contracts can only pay the seller or the buyer. Nobody can add an address later.

## Proof on mainnet

**These are our own tests.** The NOID, contracts and transactions are real. The seller and buyer are both our test addresses, and the naira is pretend. Nobody outside the project has used Solvit yet.

A test sale made through the app:

![Trade S-107 in the app, marked REAL and Sold, with each step and its transaction](docs/images/real-sale.png)
*0.2 real NOID. The ₦5,000 was typed in for the test, before we added the live price. It is not what 0.2 NOID is worth.*

All of this ran on Parano1d mainnet on 22 December 2026:

| Test sale | Path the NOID took | Who got it |
|---|---|---|
| Honest sale | Lock → Hold → Buyer | Buyer |
| Never paid | Lock → Seller | Seller |
| False payment, frozen | Lock → Hold → Recheck → Seller | Seller |
| Frozen, but really paid | Lock → Hold → Recheck → Buyer | Buyer |
| Sale with five cheating attempts | Lock → Hold → Recheck → Buyer | Buyer |
| Real watcher, first sale | Lock → Hold → Buyer | Buyer |
| Made through the app (S-107) | Lock → Hold → Buyer | Buyer |

In the first five, a test script played every role, including the watcher, to prove the contracts. In the last two, the real watcher read Demo Bank's message and moved the NOID by itself.

| What | Measured |
|---|---|
| Transactions, all confirmed | 23 |
| Attempts by the wrong person or at the wrong time | 7 of 7 refused by our node |
| From bank message to the watcher sending its transaction | about 2 seconds, in sale S-107 |
| Making the proof for one step | about 2 to 3 seconds on a 2-core laptop |
| Network fees for one honest sale | 0.0206 NOID |
| Network fees for all seven sales | 0.1558 NOID |

Every transaction is listed in [docs/contract-test.md](docs/contract-test.md).

### Check it yourself

You need Node.js. No Parano1d node, wallet, key or install:

```
git clone https://github.com/Jfash-cmd/solvit
cd solvit
npm run verify
```

[`verify-mainnet.mjs`](engine/verify-mainnet.mjs) reads each transaction from a public Parano1d data service, [Noidium](https://noidium.com). It checks that each one is confirmed, that **each contract paid the next one in the chain**, that the amounts add up, and that the last step paid the right person.

## How it works

Solvit's locked box is three linked contracts. Each has a deadline, and only one side can move the NOID at a time.

| Contract | Before its deadline | From its deadline on |
|---|---|---|
| **Lock** | The watcher moves the NOID to Hold | The seller can take it back |
| **Hold** | The seller can freeze, which moves it to Recheck | The buyer can collect |
| **Recheck** | The watcher pays the buyer if the money is in the account | The seller can take it back |

```mermaid
flowchart TD
    S([Seller]) -->|locks NOID| L[Lock]
    L -->|"watcher: payment matches"| H[Hold]
    L -->|"deadline: never paid"| S2([Seller gets it back])
    H -->|"deadline: nobody froze it"| B([Buyer collects])
    H -->|"seller freezes"| R[Recheck]
    R -->|"watcher: money is there"| B
    R -->|"deadline: money not found"| S2
```

### One sale, step by step

1. **Lock.** The seller enters how much NOID to sell. The naira amount fills in from the live market price. Solvit builds the three contracts, and the seller's own node rebuilds them to confirm the address before any NOID moves.
2. **Pay.** The buyer sends naira with the trade code.
3. **Match.** The bank sends a signed message. The watcher checks the signature, the trade code and the exact amount, then moves the NOID to Hold.
4. **Check.** The seller looks at their account. If the money is there, they do nothing.
5. **Collect.** When the hold ends, the buyer collects.

![New sale: the naira amount fills in from the live NOID price](docs/images/new-sale.png)
*Practice mode: the price is live, but the wallet and NOID are pretend.*

### When the bank says "paid" and it isn't true

Demo Bank can lie on purpose, so you can see what the hold is for:

![Demo Bank after sending a false paid message: the balance has not changed](docs/images/demo-bank.png)
*Practice mode. The bank told the watcher that S-108 was paid, but no naira arrived.*

![Solvit asking the seller whether the money is really there, with a timer](docs/images/check-your-bank.png)
*The seller sees the timer, checks the account, and taps "The money isn't there".*

After a freeze, the watcher stops relying on the message and asks the bank a different question: is the money in the account right now?

### Why the contracts are built in reverse

A Parano1d contract's address is calculated from all of its terms, including where it can pay. So Solvit creates Recheck first, then Hold, which pays Recheck, then Lock, which pays Hold. Changing any term changes the Lock address. That lets both sides confirm exactly what they are agreeing to.

### Parano1d features it uses

| Feature | What Solvit does with it | Code |
|---|---|---|
| ABI 3 custom contracts | One rule set for each of Lock, Hold and Recheck | [`contracts.mjs`](engine/contracts.mjs) |
| Closing a contract to a fixed address | Passes the full NOID from one contract to the next | [`contracts.mjs`](engine/contracts.mjs) |
| Block-height deadlines | Switch who can move the NOID, with no server deciding | [`contracts.mjs`](engine/contracts.mjs) |
| `createObject` | Builds the terms, and rebuilds them to check the address | [`contracts.mjs`](engine/contracts.mjs), [`app.mjs`](engine/app.mjs) |
| `previewObjectCall` with `expected_txid` | Checks who gets paid before signing, and signs only that exact transaction | [`watcher.mjs`](engine/watcher.mjs) |
| `getObjectInstances` | Finds the NOID in each contract and ignores tiny deposits meant to confuse the watcher | [`watcher.mjs`](engine/watcher.mjs) |

## What is real and what is simulated

| Part | Today | With a real bank |
|---|---|---|
| Contracts | Real, on Parano1d mainnet | The same |
| Watcher | Real. An off-chain Node.js service with its own wallet | The same, run independently |
| NOID | Real, in small amounts from a test wallet | The seller's own |
| Naira and bank | **Simulated.** Demo Bank is our own test service | A licensed account-data provider, with the seller's permission |
| Naira price | Live | The same |
| Seller and buyer | One test wallet plays both, so one person can show a whole sale | Two people, each with their own wallet |
| Times | Minutes, so a demo is short | At least 30 minutes to check, and at least 24 hours after a freeze |

The price is SafeTrade's NOID/USDT price through the Noidium API, times the USDT price in naira from CoinGecko. [Powered by Noidium](https://noidium.com).

## Problems we know about, and how we would solve them

**The core works:** a matching payment releases real NOID, and the safety hold gives the seller a way to stop a false one.

We found the problems below ourselves. We know how we would solve them, but **we have not built these solutions.** We left them out on purpose, because adding them now would make a small, working build too complex.

### 1. One watcher has to be trusted

- **Problem:** The watcher can't take the NOID, but it could lie. If it reports a false payment and the seller freezes, the same watcher does the second check.
- **Solution:** Give the second check to a different, independent watcher. One lying watcher could then no longer beat a freeze made in time. Later, require several watchers to agree, the way validators do.
- **Why not now:** It needs a second operator to mean anything. Two watchers on one laptop would only look independent.

### 2. The watcher can go offline

- **Problem:** The buyer pays, nobody confirms it, and the seller can take the NOID back after the deadline.
- **Solution:** Add a backup window. After the first deadline, a second watcher gets a short time to confirm the payment before the seller can take the NOID back.
- **Why not now:** It adds a fourth contract to every sale and makes honest refunds slower.

### 3. The bank itself can be hacked

- **Problem:** A false message is stopped if the seller freezes in time. If the hacker also changes the account records, the second check is fooled too.
- **Solution:** Use longer holds for larger sales, and read the account through a second, separate route where one exists.
- **Why not now:** Demo Bank is the only bank here, so there is no second route to read.

### 4. The seller might not check in time

- **Problem:** If a payment is false and nobody freezes the sale, the buyer can collect.
- **Solution:** Send an alert when a hold starts, and let the seller choose a longer hold.
- **Why not now:** The app already offers different hold times. Alerts need accounts and a messaging service.

### 5. A payment can be reversed after the sale

- **Problem:** Once the buyer collects, the NOID can't be recovered.
- **Solution:** Match the shortest allowed hold to how long that type of payment can be reversed.
- **Why not now:** The right times depend on real banks and payment types.

### 6. Paying early doesn't mean collecting early

- **Problem:** Deadlines are block numbers fixed when the sale is created. With 1 hour to pay and a 30-minute hold, the buyer collects after 1 hour 30 minutes, even if they pay in the first minute.
- **Solution:** Sellers can already choose a shorter time to pay. Next, let the buyer agree the time first, so a buyer who is ready gets a short one.
- **Why not now:** Fixed deadlines keep the contracts simple, and they always give the seller the full hold.

### 7. No real bank is connected

- **Problem:** Solvit can't read a real naira account yet.
- **Solution:** Connect a licensed account-data provider. Only the part that reads payments would change. The matching rules and contracts could stay the same.
- **Why not now:** It needs a business agreement and real customers' bank data, which don't belong in a hackathon demo.

## Where trust sits

- **The seller** can't take the NOID back early, and can't keep it by freezing a sale that was really paid, as long as the watcher does its job.
- **The buyer** can't collect before the hold ends, or at all if the payment is never confirmed.
- **The watcher** can't send NOID to itself or a stranger. It is trusted to stay online and tell the truth.
- **The bank** is trusted to keep correct account records. A false message alone isn't enough if the seller freezes in time.

Solvit is not fully trustless. It removes the release button and limits what each side can do.

## Run it

**In your browser, sample data.** Open the [app](https://jfash-cmd.github.io/solvit/app.html). Nothing to install, and no NOID or naira moves.

To run the real watcher and Demo Bank, you need Node.js 26. There are no packages to install.

**Practice, no NOID.** A pretend node with fast blocks:

```
npm run practice
```

Open http://localhost:4191/app.html, make a sale, then use Demo Bank to pay it or fake a payment.

**Real NOID on Parano1d mainnet.** You need two synced Parano1d nodes with separate test wallets: the seller and buyer on port 9601 (three addresses, NOID on the first), and the watcher on port 9611.

```
npm start
```

Open http://localhost:4190/app.html. Buttons on this page spend real NOID from the test wallet, so never use a wallet you care about. Sales are limited to 0.2 to 1 NOID.

**Tests, no NOID:**

```
npm test
```

## Tests

27 automated tests run the real watcher, Demo Bank and app service against a pretend node:

- **Every outcome:** honest, never paid, false payment, reversed payment, and a freeze after a real payment
- **Attempts to trick the watcher:** wrong amounts, wrong codes, altered bank messages, extra NOID sent to an old contract, and hundreds of tiny deposits
- **Things going wrong:** restarts, a node outage, double clicks, and an unavailable or out-of-date price
- **Other websites** trying to use the wallet through the browser

**Not tested:** the seven refused attempts on mainnet were stopped by our own node before sending. We have not tried sending an invalid call straight to the network from a modified wallet. We also haven't tested the app on a real iPhone.

## Where things are

| Path | What it is |
|---|---|
| [`engine/contracts.mjs`](engine/contracts.mjs) | Builds the three linked contracts |
| [`engine/watcher.mjs`](engine/watcher.mjs), [`engine/rules.mjs`](engine/rules.mjs) | The watcher and its decisions |
| [`engine/bank.mjs`](engine/bank.mjs) | Demo Bank |
| [`engine/app.mjs`](engine/app.mjs) | Local service that runs everything and serves the screens |
| [`engine/price.mjs`](engine/price.mjs) | The live NOID price in naira |
| [`engine/fake-node.mjs`](engine/fake-node.mjs) | Pretend node for practice and tests |
| [`engine/verify-mainnet.mjs`](engine/verify-mainnet.mjs) | Checks our mainnet test sales against public data |
| [`ui/`](ui) | Website, app and Demo Bank screens |
| [`docs/contract-test.md`](docs/contract-test.md) | The mainnet test plan, results and transactions |

## Status

| | |
|---|---|
| Contracts, watcher, Demo Bank and app | ✅ Working together with real NOID |
| Public proof of every mainnet test sale | ✅ `npm run verify` |
| Public website | ✅ [Online](https://jfash-cmd.github.io/solvit/), with sample data only. Real NOID runs on your own computer |
| Demo video | Not recorded yet |
| Real bank | Not connected |

## Work done before the hackathon build period

Everything in this repository so far was made in December 2026, before the build period, which opens on January 1, 2027. It was made with help from an AI coding assistant.

## Licence

[MIT](LICENSE)
