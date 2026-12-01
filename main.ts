// Dip-ladder bot for the cbBTC/USDC 24h bars-replay race.
//
// Idea: BTC minute bars mean-revert around a slow trailing average far more
// often than they trend through it, but every round trip costs ~26 bps in
// fees, slippage and pool impact. So the bot only buys real pullbacks below
// a 90-bar average of closes, averages down at most twice on deeper dips,
// and exits in stages off its own average cost instead of chasing momentum.
// A stop and a time exit bound the loss on the days the dip keeps dipping.
// Every decision comes only from bar closes and the account the harness
// reports: no clock, no environment, no randomness, so two runs agree
// byte for byte.

import { createInterface } from 'node:readline';

const BPS = 10000n;

const CFG = {
  smaBars: 90, // trailing closes averaged for the reference price
  entryDipBps: 40, // buy when the close sits this far below the average
  crashDipBps: 300, // refuse entries deeper than this (falling knife)
  entryCashBps: 3000, // first buy spends this share of cash (30%)
  addDipBps: 25, // average down when this far below average cost
  addCashBps: 5000, // an add spends this share of remaining cash (50%)
  maxAdds: 2, // average-down buys per position
  addCooldownBars: 8, // bars between buys of one position
  exitCooldownBars: 15, // bars after an exit before a fresh entry
  trimGainBps: 45, // sell half the position at this gain off average cost
  fullGainBps: 90, // sell everything at this gain off average cost
  stopLossBps: 150, // sell everything at this loss off average cost
  maxHoldBars: 360, // sell everything after holding this long
  maxSlippageBps: 150, // headroom over the 2 bps slippage + own impact
};

const state = {
  symbol: '',
  priceScale: 0,
  qtyScale: 0,
  quoteScale: 6,
  cash: 0n,
  minNotional: 0n,
  warmupBars: 0,
  closes: [],
  lastBuySeq: -1e9,
  lastExitSeq: -1e9,
  adds: 0,
  holdStartSeq: -1,
  posQty: 0n,
  posCost: 0n,
};

function pow10(n) {
  return 10n ** BigInt(n);
}

// Average cost of the open position as a price at price_scale, or null flat.
function avgCostPrice() {
  if (state.posQty === 0n) return null;
  return (state.posCost * pow10(state.qtyScale + state.priceScale)) /
    (state.posQty * pow10(state.quoteScale));
}

// Quote value of qty units at a price, truncated.
function valueAt(qty, price) {
  return (qty * price * pow10(state.quoteScale)) /
    pow10(state.qtyScale + state.priceScale);
}

function sma() {
  const n = CFG.smaBars;
  const closes = state.closes;
  if (closes.length < n) return null;
  let sum = 0n;
  for (let i = closes.length - n; i < closes.length; i++) sum += closes[i];
  return sum / BigInt(n);
}

function decide(seq, close) {
  const ref = sma();
  if (ref === null) return [];
  if (state.warmupBars > 0 && seq < state.warmupBars) return [];

  const cost = avgCostPrice();
  if (cost !== null && state.posQty > 0n) {
    // Holding: exits first, then a possible average-down.
    const gainBps = ((close - cost) * BPS) / cost;
    const heldBars = seq - state.holdStartSeq;
    if (gainBps >= BigInt(CFG.fullGainBps) || gainBps <= -BigInt(CFG.stopLossBps) ||
        heldBars >= CFG.maxHoldBars) {
      state.lastExitSeq = seq;
      state.adds = 0;
      state.holdStartSeq = -1;
      return [{ side: 'sell', symbol: state.symbol, qty: state.posQty.toString(), max_slippage_bps: CFG.maxSlippageBps }];
    }
    if (gainBps >= BigInt(CFG.trimGainBps) && seq - state.lastExitSeq >= 5) {
      const half = state.posQty / 2n;
      if (half > 0n && valueAt(half, close) >= state.minNotional) {
        state.lastExitSeq = seq;
        return [{ side: 'sell', symbol: state.symbol, qty: half.toString(), max_slippage_bps: CFG.maxSlippageBps }];
      }
    }
    if (gainBps <= -BigInt(CFG.addDipBps) && state.adds < CFG.maxAdds &&
        seq - state.lastBuySeq >= CFG.addCooldownBars) {
      const spend = (state.cash * BigInt(CFG.addCashBps)) / BPS;
      if (spend >= state.minNotional) {
        state.lastBuySeq = seq;
        state.adds += 1;
        return [{ side: 'buy', symbol: state.symbol, notional_quote_units: spend.toString(), max_slippage_bps: CFG.maxSlippageBps }];
      }
    }
    return [];
  }

  // Flat: only a pullback entry, after the post-exit cooldown.
  if (seq - state.lastExitSeq < CFG.exitCooldownBars) return [];
  const dipBps = ((ref - close) * BPS) / ref;
  if (dipBps < BigInt(CFG.entryDipBps) || dipBps > BigInt(CFG.crashDipBps)) return [];
  const spend = (state.cash * BigInt(CFG.entryCashBps)) / BPS;
  if (spend < state.minNotional) return [];
  state.lastBuySeq = seq;
  state.adds = 0;
  state.holdStartSeq = seq;
  return [{ side: 'buy', symbol: state.symbol, notional_quote_units: spend.toString(), max_slippage_bps: CFG.maxSlippageBps }];
}

async function main() {
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  let orderNo = 1;
  for await (const line of lines) {
    if (line.trim() === '') continue;
    const msg = JSON.parse(line);
    if (msg.type === 'hello') {
      const sym = msg.symbols[0];
      state.symbol = sym.symbol;
      state.priceScale = sym.price_scale;
      state.qtyScale = sym.qty_scale;
      state.quoteScale = msg.capital.quote_scale;
      state.cash = BigInt(msg.capital.quote_units);
      state.minNotional = BigInt(msg.fees.min_notional_quote_units);
      state.warmupBars = msg.warmup_bars ?? 0;
      continue;
    }
    if (msg.type === 'done') break;
    if (msg.type !== 'batch') throw new Error(`unknown message type ${msg.type}`);

    const account = msg.account;
    state.cash = BigInt(account.cash_quote_units);
    const pos = account.positions.find((p) => p.symbol === state.symbol);
    state.posQty = pos ? BigInt(pos.qty) : 0n;
    state.posCost = pos ? BigInt(pos.cost_quote_units) : 0n;
    if (state.posQty === 0n) state.holdStartSeq = -1;
    else if (state.holdStartSeq === -1) state.holdStartSeq = msg.seq;

    let close = null;
    for (const bar of msg.bars) {
      if (bar.symbol === state.symbol) close = BigInt(bar.c);
    }
    if (close !== null) state.closes.push(close);

    const orders = close === null ? [] : decide(msg.seq, close);
    for (const o of orders) o.client_id = `o${orderNo++}`;
    process.stdout.write(JSON.stringify({ type: 'reply', seq: msg.seq, orders }) + '\n');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
