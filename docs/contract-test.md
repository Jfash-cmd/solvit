# First contract test

**Question:** can one Parano1d contract pass its NOID to the next?

## What we know (22 December 2026)

- **By the rules: yes.** Closing a contract pays one fixed address, and a contract has its own address. The docs and the v2.1.0 source allow any address there.
- **On our node:** the three contracts are created and linked correctly (`check-unfunded.mjs`, all checks pass). No NOID was used.
- **On the live network: yes.** All four paths worked with real NOID on 22 December 2026. See Results.

## How it is built

Made in reverse order: Recheck, then Hold (pays Recheck), then Lock (pays Hold).

| Contract | Before its deadline | From its deadline on |
|---|---|---|
| Lock | Watcher sends it to Hold | Seller takes it back |
| Hold | Seller freezes it, sends it to Recheck | Buyer collects |
| Recheck | Watcher pays the buyer | Seller takes it back |

The watcher is never a destination, so it cannot pay itself.

## Design change we need

Deadlines are block numbers fixed before the NOID is locked. The hold cannot start "when the payment lands". It ends at a fixed time: the pay deadline plus 30 minutes.

Example: 1 hour to pay, 30-minute hold. The buyer can always collect 1 hour 30 minutes after the start, even if they paid in minute 5. The seller always gets at least 30 minutes to check. Shorter pay times mean shorter waits. The app and website must say this.

## Live test (about 1.2 NOID in use, only network fees are spent)

| Path | Must happen |
|---|---|
| Honest sale | Buyer gets the NOID. Early grabs by seller, stranger and buyer are refused |
| Never paid | Seller gets it back. A late watcher is refused |
| Fake payment, frozen | Seller gets it back after the recheck |
| Frozen, but really paid | Watcher pays the buyer |

Deadlines are shortened to minutes. Expected run time: about 20 minutes.

## Backup if passing NOID on fails

Use only Lock, with the buyer as its destination: watcher confirms and the buyer is paid, or the deadline passes and the seller takes it back. This loses the safety hold and Freeze, so the watcher waits 30 minutes before confirming, and the seller can only object to the watcher, not to the contract. Weaker, and we would say so.

## Results (22 December 2026, Parano1d mainnet)

| Path | Result |
|---|---|
| Honest sale | Pass |
| Never paid | Pass on the second run. First run stopped on a script error, with the NOID still locked |
| Fake payment, frozen | Pass |
| Frozen, but really paid | Pass |
| Seven wrong-person or wrong-time attempts | All refused: "not the contract authority at this height" |

- Fees: 0.009 NOID to lock, 0.0058 for each later step. All 2 NOID accounted for: 1.8854 left, 0.1146 in fees.
- Proof time on the build laptop: about 2 to 3 seconds per step.
- Three attempts in the first run failed for the wrong reason (address switching) and were not counted. They were repeated properly.
- Limit: refusals came from our own node's check before sending. A modified wallet sending an invalid call straight to the network was not tested.
- For the product: seller, watcher and buyer need separate wallets, because one wallet cannot switch address while a transaction is pending.

Shortened deadlines were used, minutes instead of hours.

## Transactions on Parano1d mainnet

Run `npm run verify` to check them against public data.

| Step | Transaction |
|---|---|
| Honest sale / locked | `b78106be32f37cfc23c2b01d0b0c88317b81732eb92e6bed66784b941bc40c36` |
| Never paid / locked | `d7c4e95556825fab1e51cf1b9a74eb62f3595ebb4b038849d4f7a8cd8a9ac6f6` |
| Fake payment, frozen / locked | `1e3705fe76cf131fe902771d76e08c7e698b9f00b2e7eaaff7126c912c2a5ef8` |
| Frozen, but really paid / locked | `3034fb6fce58360975a00c7e5714e977ac7ccaf2487ff74bdec69db3c197c74a` |
| Fake payment, frozen / false paid | `da173297e87f94d10d4bff952dadd18d57a519629e523e73a3e955a3ee1392a0` |
| Frozen, but really paid / paid | `36d7bc0b8aaf6b96f01f0fa79f4afb365c06bb0fdfedc3c77fffd6200635b70a` |
| Honest sale / paid | `be52b50ba725da45accd7c43348ec45de8b1e863fb7753f187dd70fd57aafcd4` |
| Fake payment, frozen / freeze | `762e97148614b8d886c495447fe7a7a21c1b3938f4d857384f7580bdc89bd206` |
| Frozen, but really paid / freeze | `d86b6635c088a3e0b322aed16765bde40f33bfeb56af8841860b4dd240ea0443` |
| Frozen, but really paid / confirmed | `428843afd53a7216a16698bb92e37a264ce2178c5e46669e30116a5d14e9c34a` |
| Honest sale / collect | `8b1e38c1f0c1b45f85a807148c154741593b0521abc3b4a60cd81a294e811a11` |
| Fake payment, frozen / take back | `25a0cbc3c9fec48ceb7cd9a91a545a1027fceead49baa223d103bbcdc7adcbf9` |
| Attacks / locked | `8fdd7d363e8f6e2ec54b2946173b9dd225f3fc6eed3df333cdb8300db51442fe` |
| Never paid, taken back | `da46bd113f18786f0262dbd43c3743a5fc64fe952b5df534cd0f29ed0bcfe10b` |
| Attacks / paid | `a1a768bfb1a859fcef4dce94ea193bbc3395c4642a3c5343fae915bbc87176b2` |
| Attacks / freeze | `1413397bbbc007725eff92781c01daa183933cff6cda295c5405cc8e68f97d17` |
| Attacks / confirmed | `6423adcc6112c05114ddaadae96684979fe92ff1497e1d03322085d7ffbb62a9` |
| Watcher test / seller locks | `6ca444ca746bd1195e74054733d94b9ade8c74b26bf465a7d117977cb4bb41b1` |
| Watcher test / watcher moves it to Hold | `185b62fd4286ea65b1f7e713ddc587e184d21c699040ea9f06c9c042085878cc` |
| Watcher test / buyer collects | `e3c623ae106e3f5f86da1d68ffed57feff7aac98889c7acfcf8c93701bb1b4e1` |
| App S-107 / seller locks | `f3f9bf78542b9d1639fa705ae17a19d898e26f8da133c86a171e96d35f511c34` |
| App S-107 / watcher moves it to Hold | `0da74480be9279fc964f22c8f4e38e0ae1db53aa4233880a4e749f35e57c70be` |
| App S-107 / buyer collects | `84cfd60946021e143908467f54e28c3b8d806e6c683c32b4cac95c2a462ff4bd` |
