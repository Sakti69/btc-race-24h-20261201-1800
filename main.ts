import {
  runBars,
  type BarsState,
  type Batch,
  type OrderInput,
} from "./vendor/makefun-bars.ts";

// Dip Rider for CBBTC/USDC, 1-minute bars.
//
// A full-size round trip costs roughly 40 bps on this window (4 bps fee,
// 2 bps modelled slippage and about 14 bps of pool impact per side at the
// depths the dev window actually carries), so the bot only trades when the
// tape has already fallen a long way and has started to turn back up.
// It buys the dip with all its cash, rides the snap-back, and gets out on
// a take-profit or a trailing stop. Long only, one position, never averages
// down, never re-enters the same move.
//
// Two setups, each with its own exit:
//
//   Main arm — an ordinary intraday dip: the close is 45+ bps below the
//   close 30 bars ago and has turned up 10+ bps over the last 10 bars.
//   Exits on a 300 bps take-profit or an 80 bps trailing stop from the
//   peak since entry, so a slow grind up can run most of the day.
//
//   Washout arm — a genuine sell-off: the close is 150+ bps below the
//   close 60 bars ago and has turned up 30+ bps over the last 10 bars.
//   Exits on a 60 bps trailing stop and carries no take-profit, so a real
//   bounce is never cut short by an arbitrary target.
//
// After every exit the bot waits 30 bars before it can buy again, so it
// cannot chase the same falling knife twice. When no setup is present it
// simply waits in cash; cash earns nothing, but a bad trade costs more.
//
// Tuned against the frozen dev window in the kit (BTC +287 bps over the
// window, max 1-minute move about 52 bps): the main arm buys the dip at
// bar 288, rides the day's grind to +303 bps and sells at bar 894, then
// buys a second dip at bar 1285 and stops out at -84 bps. Net about
// +$22 on $1,000, 4 fills, max drawdown about 1.0%.

const SYMBOL = "CBBTC";

// Main arm.
const MAIN_LOOK = 30; // bars back for the drop
const MAIN_DROP_BPS = 45; // close this far below the close MAIN_LOOK ago
const MAIN_TURN_LOOK = 10; // bars back for the turn
const MAIN_TURN_BPS = 10; // close this far above the close TURN_LOOK ago
const MAIN_TAKE_BPS = 300; // sell this far above the entry price
const MAIN_TRAIL_BPS = 80; // or this far below the peak since entry

// Washout arm.
const WASH_LOOK = 60;
const WASH_DROP_BPS = 150;
const WASH_TURN_LOOK = 10;
const WASH_TURN_BPS = 30;
const WASH_TRAIL_BPS = 60; // no take-profit on this arm

// Shared.
const COOLDOWN_BARS = 30; // bars to wait after an exit before re-entering
const MAX_SLIP_BPS = 200; // largest 1-minute move on the dev window is ~52 bps

const closes: number[] = [];
let peakSinceEntry = 0;
let entryPrice = 0;
let lastExitBar = -1000000;
let liveArm: "main" | "wash" | "" = "";

function closeUsd(state: BarsState): number | null {
  const raw = state.close(SYMBOL);
  if (raw === null) return null;
  const sym = state.symbols.get(SYMBOL);
  if (sym === undefined) return null;
  return Number(raw) / 10 ** sym.price_scale;
}

function retBps(now: number, then: number): number {
  return (now / then - 1) * 10000;
}

const bot = {
  onBatch(state: BarsState, _batch: Batch): OrderInput[] {
    if (state.warmingUp) return [];
    const price = closeUsd(state);
    if (price === null) return [];
    closes.push(price);
    const i = closes.length - 1;

    const pos = state.positions.get(SYMBOL);
    const held = pos !== undefined && pos.qty > 0n;

    if (held) {
      if (price > peakSinceEntry) peakSinceEntry = price;
      const trail =
        liveArm === "wash" ? WASH_TRAIL_BPS : MAIN_TRAIL_BPS;
      const take =
        liveArm === "wash"
          ? Number.POSITIVE_INFINITY
          : MAIN_TAKE_BPS;
      const downBps = retBps(price, peakSinceEntry);
      const upBps = retBps(price, entryPrice);
      if (downBps <= -trail || upBps >= take) {
        // Do not clear liveArm here: if this sell is rejected (no bar at
        // the next open, or the open moved past the slippage cap) the
        // position is still held on the next bar, and the exit must be
        // retried with this arm's own numbers. liveArm is overwritten by
        // the next buy.
        lastExitBar = i;
        return [
          {
            side: "sell",
            symbol: SYMBOL,
            qty: pos.qty,
            max_slippage_bps: MAX_SLIP_BPS,
          },
        ];
      }
      return [];
    }

    if (i - lastExitBar < COOLDOWN_BARS) return [];

    const turnMain =
      i >= MAIN_TURN_LOOK ? retBps(price, closes[i - MAIN_TURN_LOOK]) : -99999;
    const turnWash =
      i >= WASH_TURN_LOOK ? retBps(price, closes[i - WASH_TURN_LOOK]) : -99999;

    let arm: "main" | "wash" | "" = "";
    if (i >= MAIN_LOOK) {
      const drop = retBps(price, closes[i - MAIN_LOOK]);
      if (drop <= -MAIN_DROP_BPS && turnMain >= MAIN_TURN_BPS) {
        arm = "main";
      }
    }
    if (arm === "" && i >= WASH_LOOK) {
      const drop = retBps(price, closes[i - WASH_LOOK]);
      if (drop <= -WASH_DROP_BPS && turnWash >= WASH_TURN_BPS) {
        arm = "wash";
      }
    }

    if (arm !== "" && state.cash > 1000000n) {
      // If this buy is rejected (no bar at the next open, or the open
      // moved past the slippage cap), no position is held, so the entry
      // conditions are simply re-checked on the next bar and the buy is
      // retried while the setup still holds.
      liveArm = arm;
      peakSinceEntry = price;
      entryPrice = price;
      return [
        {
          side: "buy",
          symbol: SYMBOL,
          notional_quote_units: state.cash,
          max_slippage_bps: MAX_SLIP_BPS,
        },
      ];
    }
    return [];
  },
};

await runBars(bot);
