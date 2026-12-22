// Solvit's three linked ABI 3 contracts.
//
//            before its deadline          from its deadline on
//   Lock     watcher -> Hold              seller  -> seller
//   Hold     seller  -> Recheck (Freeze)  buyer   -> buyer
//   Recheck  watcher -> buyer             seller  -> seller
//
// Each contract may only be closed, and only to the address written into it. An address commits to
// all of a contract's terms, so they are made in reverse: Recheck, then Hold, then Lock.
import { rpc as localRpc } from './rpc.mjs';

export const BLOCK_SECONDS = 30;

function rule({ nonce, before, after, deadline, maxFee }) {
  return {
    kind: 'custom_program',
    definition: {
      state: [String(nonce), '0'], // unique per sale, so equal sales never share an address
      program: [],
      claim_authority: before.who, claim_recipient: before.to,
      recovery_authority: after.who, recovery_recipient: after.to,
      deadline_height: deadline,
      max_fee_micronoid: maxFee, max_payout_micronoid: 0, min_retained_micronoid: 1,
      claim_can_continue: false, claim_can_close: true,
      recovery_can_continue: false, recovery_can_close: true,
      unrestricted_payout_recipient: false,
    },
  };
}

export async function buildSale({ nonce, seller, buyer, watcher, payBy, holdUntil, recheckUntil, maxFee = 50_000 }, rpc = localRpc) {
  if (new Set([seller, buyer, watcher]).size !== 3) throw new Error('Seller, buyer and watcher must be three different addresses');
  if (!(payBy < holdUntil && holdUntil < recheckUntil)) throw new Error('Deadlines must be in order: pay, hold, recheck');
  const make = r => rpc('createObject', rule({ nonce, maxFee, ...r }));
  const recheck = await make({ before: { who: watcher, to: buyer }, after: { who: seller, to: seller }, deadline: recheckUntil });
  const hold = await make({ before: { who: seller, to: recheck.address }, after: { who: buyer, to: buyer }, deadline: holdUntil });
  const lock = await make({ before: { who: watcher, to: hold.address }, after: { who: seller, to: seller }, deadline: payBy });
  return { lock, hold, recheck };
}

// Rebuild the sale from its agreed terms and compare. The buyer runs this before paying.
export async function verifySale(terms, lockAddress, rpc = localRpc) {
  return (await buildSale(terms, rpc)).lock.address === lockAddress;
}
