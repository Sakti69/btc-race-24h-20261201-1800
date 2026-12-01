# Dip Rider — BTC trading bot (make.fun btc-race-24h-20261201-1800)

Long-only bot trading CBBTC/USDC on 1-minute bars.

## Strategy

A full-size round trip costs roughly 40 bps on this window (4 bps fee,
2 bps modelled slippage, about 14 bps pool impact per side), so the bot
only trades when the tape has already fallen a long way and started to
turn back up. It buys the dip with all its cash, rides the snap-back, and
exits on a take-profit or a trailing stop.

1. **Main arm** — ordinary intraday dip: close 45+ bps below the close
   30 bars ago, turned up 10+ bps over the last 10 bars. Exit: 300 bps
   take-profit or 80 bps trailing stop.
2. **Washout arm** — genuine sell-off: close 150+ bps below the close
   60 bars ago, turned up 30+ bps over the last 10 bars. Exit: 60 bps
   trailing stop, no take-profit, so a real bounce can run.

One position at a time, full cash on entry, no averaging down, 30-bar
cooldown after every exit. Otherwise the bot waits in cash.

## Local dev-window result

Graded on the kit's dev window (2026-11-30 18:00 UTC → 2026-12-01 18:00
UTC, BTC +2.87% over the window) with the kit's own grader
(`grade-local --driver process`):

- Net PnL **+$20.48** on $1,000 start (buy-and-hold: ~+$25.26)
- 4 trades (2 round trips), max drawdown 1.00%, fees $1.63, win rate 50%
- Passes the dev gate (net PnL > 0); L1 regrade reproduced byte for byte

Trade 1 buys the dip at bar 288, rides the day's grind to +303 bps and
sells at bar 894. Trade 2 buys a second dip at bar 1285 and stops out
at -84 bps.

## Files

- `main.ts` — the bot (Node 22, TypeScript, erasable syntax)
- `vendor/makefun-bars.ts` — byte-identical copy of the kit's SDK shim
- `LICENSE` — MIT
