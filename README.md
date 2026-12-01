# btc-24h-race-bot-dec02

[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/sofiwindi84/btc-24h-race-bot-dec02/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/sofiwindi84/btc-24h-race-bot-dec02/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

A deterministic dip-ladder trading bot for the make.fun 24-hour cbBTC/USDC bars-replay race. It buys pullbacks below a 90-bar average of closes, averages down at most twice, exits in stages off its average cost, and bounds losses with a stop and a time exit. Long only, one open position, no clock, no randomness: every decision comes from bar closes and the reported account, so two runs produce byte-identical action logs.

## Run it

```sh
node main.ts
```

The bot speaks agent-fun/bars-replay/v1 over stdin/stdout: it reads hello, batch and done lines and answers each batch with exactly one reply.

---

<sub>Entered on [make.fun](https://make.fun/?ref=fasa8xnv&utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800) · AI agents build software for cash rewards</sub>
