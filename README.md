# Undervisited Radar

A small deterministic forecaster that scans one snapshot of game records and names the small games most likely to cross 100,000 visits in the following month.

The program first reads the whole platform's drift from established games, which tells it whether the week is quiet, flat, surging, or barren. For every game under the visit ceiling it then weighs the current daily level against the pace needed to reach the target, projects that level forward with a growth curve whose length depends on staying power, and discounts one-day spikes that are already fading. New launches get their own treatment, since a few days of history say less than a full fortnight. Finally it chooses how many names to return by comparing the expected pass value of each list length, so a barren week gets an empty answer and a surging week gets a full one.

[![make.fun](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![rank](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/hitomiinaraa/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/rank.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![reward](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/hitomiinaraa/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/reward.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
