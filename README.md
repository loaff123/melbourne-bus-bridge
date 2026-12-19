# Melbourne transit

[Open the two-bus demo on GitHub Pages](https://loaff123.github.io/melbourne-bus-bridge/) · [简体中文](#简体中文) · [Run locally](#run-locally)

**One line is down. Where do two buses go?** Close the Swanston Street section of Melbourne tram 6. In this simulation, the forecast sends one bus from the Arts Precinct via Flinders Street to RMIT and one from Melbourne Central to the Arts Precinct, both at **07:12**.

That gets **52 of 120** passengers to their destinations on time, up from **19** with the starting dispatch. Sending both buses to the busiest stop does even better on this draw, with **56** on time. These are simulated outcomes from a frozen timetable.

![Interactive comparison of two dispatches with the same Melbourne queues and tram delays](docs/screens/compare-1440.png)

Choose a route and time for each bus. **Compare plans** plays the same morning twice, side by side. Tap a dark queue marker to inspect a passenger. Try P012 under **Your plan** to see a full bus, three walking legs and a missed connection. Use **中文** to switch languages without resetting. Press Space to pause and the arrow keys to step through the morning. The clock controls the queues. Headline outcomes cover the full run.

[Opening map](docs/screens/normal-1440.png) · [Mobile closure](docs/screens/closed-390.png) · [Mobile itinerary](docs/screens/journey-390.png) · [中文界面](docs/screens/zh-390.png)

## What the experiment shows

| Policy | Demo on time / 120 | Mean on time / 120 over 30 held-out mornings |
|---|---:|---:|
| Normal trams | 99 | 103.57 |
| Closure without buses | 12 | 26.13 |
| Busiest stop first | 56 | 51.57 |
| Your starting plan | 19 | 38.23 |
| Forecast plan | 52 | 53.30 |

The forecast plan averaged **15.07 more on-time arrivals** than the starter across 30 paired runs. It won 21, tied once and lost eight. Dispersed demand reversed the average benefit. Passengers still waiting, walking or riding at 09:30 count in the denominator and their measured waits stop at 09:30. Read the [distributions and trade-offs](docs/EVALUATION.md) before applying any conclusion beyond this sample.

* [Routing](docs/ROUTING.md) uses up to three RAPTOR boarding rounds. The independent graph check matched all 64 Melbourne and 64 synthetic journeys.
* [Simulation](docs/SIMULATION.md) splits trams at the cut. A time-ordered event queue tracks walks, boarding, capacity denials and missed connections. At every event the ledger checks passenger conservation and vehicle loads.
* [Scheduling](docs/PLANNING.md) screens 256 feasible pairs on a separate peak forecast. The full simulator replays 12 shortlisted pairs without seeing future demand or delays. This search is approximate. The forecast and visitor outcomes are recomputed in the browser. The 30-run study is labelled as cached.
* **Try the eight-stop example** below the outcomes to change the direction and start time of two one-seat buses. All 25 legal pairs are scored live. A separate hand calculation checks the optimum. With both departing at 07:02 in opposite directions, four riders arrive on time after 200 seconds of combined waiting.

[45-second silent storyboard, three scenarios, independent recount and CV bullet](docs/DEMO.md) · [Checks and limitations](docs/PROGRESS.md)

## Run locally

Use Node 24.22.3, pnpm 11.25.0 and Python 3.12.14. The simulation is JavaScript and the data tools use Python’s standard library. The committed extract is sufficient for a full offline reconstruction after installing the development packages.

```sh
python3 -m venv .venv
pnpm install --frozen-lockfile
.venv/bin/python scripts/extract_gtfs.py
.venv/bin/python -m unittest discover -s tests -p 'test_*.py' -v
pnpm test
pnpm evaluate
pnpm build
pnpm start
```

Open [the local project path](http://localhost:3000/melbourne-bus-bridge/). The static site uses relative local assets. No API, map tile server or account is needed. The source lives in [src](src), the static output in `dist/` and the [deployment guide](docs/DEPLOY.md) explains how the two branches are kept separate.

For browser tests use the installed Chromium at `/usr/bin/chromium`, set `CHROMIUM_PATH`, or run `pnpm exec playwright install chromium`. After building, run the following in a second terminal. The browser suite starts its own local server.

```sh
pnpm test:browser
node scripts/evaluate.js --seed 35 --delay-seed 22 --profile dispersed --count 80 --pairs 6
node scripts/audit.js
```

The custom example changes the demand, tram delays and number of replications. Run `pnpm evaluate` to restore the reference export. See [paired results](docs/EVALUATION.md) and the [full P012 trace](docs/results/trace.json).

## Data and reuse

Adapted from [GTFS Schedule](https://opendata.transport.vic.gov.au/dataset/gtfs-schedule), Department of Transport and Planning, Victoria ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). The [18 December 2026 snapshot](docs/DATA.md) was clipped to 95 directional platforms on routes 6, 11, 57, 75 and 86 for Tuesday 22 December, 07:00–09:30 Melbourne time. All 201 selected trips cross the boundary. Full stop-time records survive in the filtered evidence archive. I normalised times, retained platform IDs, resolved published pathways and added 246 directed walking assumptions. Other trams, trains, ordinary buses and outside alternatives are excluded.

The [street database](data/streets.json) is adapted from © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). See [map processing](docs/MAP.md). Inter is licensed under SIL OFL 1.1. Original project code and documentation use the [MIT licence](LICENSE). Retain the data credits and separate licences when sharing.

## 简体中文

[打开互动演示](https://loaff123.github.io/melbourne-bus-bridge/) 后点击右上角“中文”。封闭中央站和弗林德斯街站之间的 6 路电车路段，调整两辆接驳巴士的路线及发车时间，然后选择“比较方案”。两边使用同一批乘客和相同延误。点选队列即可查看个人行程。

本次模拟中，预测方案建议两车都在 07:12 发车，一辆从艺术区开往 RMIT，另一辆从中央站开往艺术区。120 人中，初始调度有 19 人准时到达，预测方案有 52 人，最繁忙站优先方案有 56 人。结果只适用于这个离线实验。时刻表和站台来自维州交通部门，乘客、延误、封闭、接驳时间及容量均为模拟或假设。

按上方 [本地运行](#run-locally) 的命令安装锁定依赖、重建数据并运行测试。可修改种子或客流类型后重新计算。浏览器可以导出事件、站点统计、两辆巴士的时间线和实测运行时间。源代码采用 MIT 许可，时刻表采用 CC BY 4.0，地图数据库采用 ODbL 1.0。详见[数据说明](docs/DATA.md)和[实验结果](docs/EVALUATION.md)。

优化器先根据独立的早高峰预测，对 256 种合法组合进行初筛，再用完整的事件模拟器评估其中 12 种。它不会提前获知真实模拟队列和延误。与初始方案相比，30 组配对实验中预测方案平均多 15.07 人准时到达，21 胜、1 平、8 负。09:30 时尚未到达的乘客保留在分母中，等候时间只统计至该时刻。

在运营结果下展开“八站小实验”即可调整两辆单座巴士，实时验证全部 25 种可行组合。两车均于 07:02 从 C、D 两站相向出发时，4 位乘客全部准时，总等待时间为 200 秒。按空格键暂停，用左右方向键移动一分钟。点击队列或“浏览站台”即可查看乘客的上车、步行、满员及错过换乘记录。
