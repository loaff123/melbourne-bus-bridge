import { exercise } from './exercise.js';
import { icon } from './icons.js';
import {
  network,
  config,
  visitor,
  settings,
  snapshot,
  stops,
  short,
  clock,
  suggested,
  search,
  study,
  run,
} from './model.js';
import { TransitMap, colors } from './map.js';

const $ = (selector) => document.querySelector(selector);
const app = $('#app'),
  dialog = $('#detail');
const source = 'https://github.com/loaff123/melbourne-bus-bridge';
const { start, end } = network.meta;
const rates = [15, 30, 60, 120];
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let toyIndices = [0, 0];
let zh = false,
  plan = structuredClone(visitor),
  profile = 'peak',
  mode = 'normal',
  filter = null;
let data = study(profile, plan),
  time = start + 15 * 60,
  playing = false,
  rate = 1,
  maps = [],
  lastFrame = 0,
  anchor = 0,
  raf;
const l = (en, cn) => (zh ? cn : en);
const tr = (k) =>
  ({
    normal: l('Normal service', '正常运营'),
    cut: l('Closure only', '仅封闭路段'),
    busy: l('Busiest stop first', '最繁忙站优先'),
    mine: l('Your plan', '你的方案'),
    best: l('Forecast plan', '预测方案'),
    peak: l('Peak', '早高峰'),
    dispersed: l('Dispersed', '分散出发'),
    outlying: l('Outlying', '外围站点'),
    north: l('Flinders St → RMIT', '弗林德斯街 → RMIT'),
    south: l('Central → Arts Precinct', '中央站 → 艺术区'),
    express: l('Arts Precinct → RMIT', '艺术区 → RMIT'),
    short: l('RMIT → Flinders St', 'RMIT → 弗林德斯街'),
  })[k];
const busName = (i) => l('Bus ' + i, '巴士 ' + i);
const mins = (s) => (s / 60).toFixed(1) + l(' min', ' 分钟');
const active = () => (mode === 'compare' ? 'mine' : mode);
const closed = () => mode !== 'normal';
const waitCount = (r, t) =>
  Object.values(snapshot(r.events, t).queues).reduce((n, ids) => n + ids.length, 0);
const esc = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const btn = (id, symbol, txt, cl = '', attrs = '') =>
  '<button type="button" data-act="' +
  id +
  '" class="' +
  cl +
  '" ' +
  attrs +
  '>' +
  (symbol ? icon(symbol) : '') +
  txt +
  '</button>';
const square = (id, symbol, txt, cl = '') =>
  btn(id, symbol, '', 'square ' + cl, 'aria-label="' + txt + '" title="' + txt + '"');
const option = (val, text, selected) =>
  '<option value="' + val + '"' + (selected ? ' selected' : '') + '>' + esc(text) + '</option>';
const chooser = (id, label, options, symbol = '') =>
  '<label class="choose">' +
  (symbol ? icon(symbol, 16) : '') +
  '<select id="' +
  id +
  '" aria-label="' +
  label +
  '">' +
  options +
  '</select>' +
  icon('down', 15) +
  '</label>';
const tag = (r) => '<span class="route" style="--route:' + colors[r] + '">' + r + '</span>';
const delta = (n) => (n > 0 ? '+' : '') + n;
function header() {
  return `<header><div class="wrap headrow">
    <div class="identity"><span class="logo">${icon('tram', 27)}</span>Melbourne transit</div>
    <div class="provenance">${l('Published timetables · Simulated passengers and buses', '公开时刻表 · 模拟乘客和接驳巴士')}</div>
    <nav>
    ${btn('help', 'help', '<span>' + l('How it works', '模拟说明') + '</span>', 'plain', 'aria-label="' + l('How it works', '模拟说明') + '"')}
    <a class="plain" id="source" href="${source}" target="_blank" rel="noopener" aria-label="GitHub">${icon('github', 19)}<span>GitHub ${icon('external', 14)}</span></a>
    <i></i>${btn('lang', 'globe', l('中文', 'English'), 'plain lang')}
    </nav></div></header>`;
}
function controls() {
  const cut = closed();
  const gain = data.best.stats.onTime - data.cut.stats.onTime;
  const first = !cut
    ? `
    <div class="panel-title"><h2>${l('Tram disruption', '电车中断')}</h2><span class="tram-pill">${icon('tram', 16)}${l('Route 6', '6 路')}</span></div>
    <div class="segment"><div>Melbourne Central</div><div>Flinders Street Station</div></div>
    ${btn('cut', 'ban', l('Close this section', '封闭此路段'), 'action danger')}`
    : `<div class="panel-title"><h2>${l('Forecast dispatch', '预测调度')} <small class="approx">${l('Approx.', '近似解')}</small></h2>${btn('open', 'reset', l('Reopen', '恢复运营'), 'plain reopen')}</div>
    <div class="suggest" aria-live="polite">${suggested.map((p, i) => '<div>' + icon('bus', 17) + '<strong>' + clock(p.dep) + '</strong><span>' + tr(p.route) + '</span></div>').join('')}</div>
    <div class="gain">${icon('tick', 19)}<span>${l('<strong>' + delta(gain) + ' on time</strong> vs no buses', '比无接驳方案多 <strong>' + gain + ' 人准时</strong>')}</span></div>`;
  return `<aside><section class="card first">${first}</section>
    <section class="card buses">
    <div class="panel-title"><h2>${l('Bus dispatch', '接驳调度')}</h2><span class="note">${l('20 seats each', '每辆 20 座')}</span></div>
    ${plan
      .map(
        (bus, i) => `<div class="assignment">
      <div class="busname"><span class="bus-icon">${icon('bus', 17)}</span>${busName(i + 1)}</div>
      <div class="pair">${chooser('route' + i, busName(i + 1) + l(' route', ' 路线'), config.routes.map((r) => option(r.id, tr(r.id), bus.route === r.id)).join(''))}
      ${chooser('slot' + i, busName(i + 1) + l(' departure', ' 出发时间'), config.slots.map((t) => option(t, clock(t), t === bus.dep)).join(''), 'clock')}</div>
    </div>`,
      )
      .join('')}
    ${btn('compare', mode === 'compare' ? 'pin' : 'compare', mode === 'compare' ? l('View your map', '查看你的地图') : l('Compare plans', '比较方案'), 'action primary')}
    </section></aside>`;
}
function mapPanel() {
  const dual = mode === 'compare',
    views = dual ? ['mine', 'best'] : [mode];
  const diff = data.best.stats.onTime - data.mine.stats.onTime;
  const conclusion =
    diff === 0
      ? l('Both plans tie on time', '两种方案准时人数相同')
      : (diff > 0 ? tr('best') : tr('mine')) +
        l(' · ' + Math.abs(diff) + ' more on time', '多让 ' + Math.abs(diff) + ' 人准时到达');
  return `<section class="card visual ${dual ? 'dual' : ''}">
    ${dual ? '<div class="conclusion" role="status">' + icon('chart', 20) + conclusion + '</div>' : ''}
    <div class="map-wrap">
      ${views
        .map(
          (key) => `<div class="viewport">
      ${
        dual
          ? `<div class="side ${key}"><b>${tr(key)}</b><span class="score">${data[key].stats.onTime}<small>/120 ${l('on time', '准时')}</small></span>
      <button data-act="queues" data-key="${key}">${icon('people', 15)}<span id="waiting-${key}"></span> ${l('waiting', '人等候')}</button></div>`
          : ''
      }
      <canvas tabindex="0" data-map="${key}" aria-label="${l('Melbourne tram map. Use Platforms for a text list, plus and minus to zoom.', '墨尔本电车地图。选择站台查看列表，用加减号缩放。')}"></canvas></div>`,
        )
        .join('')}
      ${
        dual
          ? ''
          : `<div class="map-status"><i class="${closed() ? 'alert' : ''}"></i>${mode === 'cut' ? l('Route 6 suspended in part', '6 路部分停运') : tr(mode)}</div>
        <div class="map-tools"><div>${square('in', 'plus', l('Zoom in', '放大'))}${square('out', 'minus', l('Zoom out', '缩小'))}</div>
        ${square('home', 'center', l('Recenter map', '重置地图'))}</div>
        <div class="legend"><span>${l('Tram routes', '电车')}</span>
        ${network.meta.routes.map((r) => '<button data-act="filter" data-route="' + r + '" aria-label="' + l('Route ', '线路 ') + r + '" aria-pressed="' + (filter === r) + '" class="' + (filter && filter !== r ? 'dim' : '') + '">' + tag(r) + '</button>').join('')}</div>`
      }
      <a class="credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>
    </div>
    <div class="playbar">
      ${square('play', playing ? 'pause' : 'play', playing ? l('Pause', '暂停') : l('Play', '播放'), 'play')}
      <output id="time">${clock(time)}</output>
      <div class="track"><input id="scrub" aria-label="${l('Simulation time', '模拟时间')}" type="range" min="${start}" max="${end}" value="${Math.floor(time)}">
      <div class="times">${Array.from({ length: 6 }, (_, i) => '<span>' + clock(start + i * 1800) + '</span>').join('')}</div></div>
      ${btn('speed', 'fast', rates[rate] + '×', 'speed', 'aria-label="' + l('Fast-forward', '快进') + '" title="' + l('Change playback speed', '更改速度') + '"')}
    </div></section>`;
}
function metrics() {
  const key = active(),
    sc = data[key].stats;
  const tile = (
    id,
    symbol,
    label,
    value,
    more = '',
    action = '',
  ) => `<${action ? 'button data-act="' + action + '"' : 'div'} class="tile ${id}">
    <span class="stat-icon">${icon(symbol, 21)}</span><div><span class="caption">${label}</span><div class="number" id="${id}">${value}${more}</div></div>${action ? icon('right', 15) : ''}</${action ? 'button' : 'div'}>`;
  return `<section class="card metrics">
   ${mode === 'compare' ? '<strong class="mine-label">' + tr('mine') + '</strong>' : ''}
   ${tile('onTime', 'tick', l('On time · final', '准时到达 · 最终'), sc.onTime, '<small> / ' + sc.total + '</small>')}
   ${tile('waiting', 'people', l('Waiting now', '正在等候'), waitCount(data[key], time), '', 'queues')}
   ${tile('average', 'clock', l('Average wait', '平均等待'), (sc.meanWait / 60).toFixed(1), '<small> ' + l('min', '分钟') + '</small>')}
   ${tile('worst', 'pin', l('Worst-affected stop', '受影响最大车站'), esc(short(sc.worstStop)), '', 'worst')}
   </section>`;
}
function outcomes() {
  const sample = data.people.find((p) => p.id === 'P012');
  const od = esc(short(sample.from)) + ' → ' + esc(short(sample.to));
  return `<section class="card outcomes"><div class="panel-title"><h2>${l('Service outcomes', '运营结果')}</h2>${chooser('profile', l('Demand profile', '客流分布'), ['peak', 'dispersed', 'outlying'].map((k) => option(k, tr(k), profile === k)).join(''), 'people')}</div>
    <p>${l('120 simulated passengers · 07:00–09:30 · Only “Waiting now” follows the clock. All other results cover the full window.', '120 位模拟乘客 · 07:00–09:30 · 只有“正在等候”随时间变化，其他指标均涵盖整个模拟时段。')}</p>
    <div class="evidence"><div class="bars">
      ${['normal', 'cut', 'busy', 'mine', 'best'].map((k) => `<button class="bar ${k} ${k === active() ? 'current' : ''}" data-act="view" data-key="${k}"><span>${tr(k)}</span><i><b style="width:${data[k].stats.onTime / 1.2}%"></b></i><strong>${data[k].stats.onTime}<small> /120</small></strong>${icon('right', 15)}</button>`).join('')}
    </div>
    <div class="passenger"><h3>${icon('people', 20)}${l('Follow a passenger', '跟踪乘客')}</h3>
       <p>${l('Tap a queue, or see how P012 travels under your plan.', '点选队列，或查看你的方案下乘客 P012 的行程。')}<br>${od}</p>
       ${btn('follow', 'walk', l('Passenger P012', '乘客 P012') + icon('arrow', 16), 'link')}
       ${btn('cutoff', 'clock', l('Waiting at 09:30', '09:30 仍在等候') + ' (' + data[active()].stats.waiting + ')' + icon('arrow', 16), 'link')}
       ${btn('stops', 'pin', l('All 95 platforms', '全部 95 个站台') + icon('arrow', 16), 'link')}
    </div></div>
    <details id="exercise"><summary>${l('Try the eight-stop example · 25 possible plans', '八站小实验 · 25 种可行方案')}</summary><div id="toy"></div></details>
    <details><summary>${l('Plan details and assumptions', '调度方案及假设')}</summary>${assumptions()}</details>
    <details><summary>${l('How did the plans perform across 30 other mornings?', '另 30 个早晨的表现如何？')}</summary>
    <p>${l('Cached experiment · 30 paired demand and delay seeds, ten per profile. The forecast plan averaged 15.1 more on-time arrivals than the initial visitor plan (21 wins, 1 tie, 8 losses, range −15 to +41) and 1.7 more than busiest-first.', '预先计算 · 30 组配对客流及延误种子，每类 10 组。与初始方案相比，优化方案平均多 15.1 人准时（21 胜、1 平、8 负，范围 −15 到 +41），比最繁忙站优先方案平均多 1.7 人。')}</p>
    <p>${l('Peak seed 10001 shows a trade-off. Compared with busiest-first, on-time arrivals rose from 51 to 53, but at Flinders Street platform 19685 they fell from 39 to 13 out of 46.', '高峰种子 10001 展现了取舍。与最繁忙站优先相比，全网准时人数从 51 提高到 53，但弗林德斯街站台 19685 的 46 人中，准时人数从 39 降至 13。')}</p></details>
    <div class="footline">${btn('export', 'download', l('Export this run (JSON)', '导出本次模拟 (JSON)'), 'plain')}
    <span>${l('Computed here', '本地实算')} · ${data[active()].runtimeMs.toFixed(1)} ms</span></div>
    </section>
    <footer>${l('Adapted from', '数据改编自')} <a href="${network.meta.source}" target="_blank" rel="noopener">GTFS Schedule</a>, Department of Transport and Planning, Victoria (<a href="${network.meta.licence}">CC BY 4.0</a>) · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> · <a href="./streets.json" download>${l('Map data', '地图数据')}</a> (<a href="./map-source.txt">ODbL 1.0</a>)</footer>`;
}
function assumptions() {
  return `<p>${l('Tuesday 22 December 2026, Melbourne time. Five routes, 95 directional platforms and 201 trips. The section on Swanston Street is closed for the whole run. Passengers know when they start. They can walk and take up to three rides. A full vehicle or missed connection triggers a new route search.', '2026 年 12 月 22 日星期二，墨尔本时间。5 条线路、95 个有方向的站台、201 班电车。斯旺斯顿街路段在整个模拟期间封闭，乘客出发时已知情，可步行并最多搭乘三趟车。车辆满员或错过换乘会触发重新规划。')}</p>
    <p>${l('Assumptions include 24 spare tram seats, tram delays up to 120 seconds, 20 seats per bus and 20 seconds at each pickup. Buses start at Flinders Street and Melbourne Central. Each runs twice in one direction and returns empty. Allow two minutes to turn at each end. Walks without a published pathway use an estimated crossing and walking time.', '假设每辆电车有 24 个空位，延误上限 120 秒。巴士各有 20 个座位，在上客站停留 20 秒，分别从弗林德斯街和中央站出发。各单向运行两趟，空车返回，两端各调头 2 分钟。无官方步行通道时估算过街和步行时间。')}</p>
    <p>${l('Peak demand concentrates starts in the first 16 minutes. Dispersed spreads them over the window. Outlying gives extra weight to outer platforms. Individual deadlines are synthetic. A final rider starts 15 seconds before cutoff. Anyone unfinished counts against the on-time share. Waiting ends at 09:30 for the calculation, even if a person is still in the queue. The worst stop has the highest mean wait by origin.', '早高峰客流集中于前 16 分钟，分散模式覆盖整个时段，外围模式增加外围站点的权重。截止时间为模拟值，最后一名乘客在结束前 15 秒出发。未到达者也计入总人数。等候在 09:30 截尾。受影响最大车站按出发站乘客平均等候时间排名。')}</p>
    <p>${l('Approximate optimiser. A separate peak forecast screens ' + search.legal + ' legal pairs and simulates ' + search.evaluated + ' without knowing actual queues or delays. It ranks on-time arrivals, total wait, the worst origin mean and empty travel, in order. This offline experiment is for comparison only.', '近似优化。独立早高峰预测在 ' + search.legal + ' 个可行组合中选出 ' + search.evaluated + ' 个进行模拟，无法预见实际队列和延误。依次考虑准时到达、总等候、最差出发站平均等候和空驶。仅用于离线实验。')}</p>
    ${['mine', 'best', 'busy'].map((k) => '<p><b>' + tr(k) + '</b><br>' + data[k].plan.map((a, i) => busName(i + 1) + ' · ' + clock(a.dep) + ' · ' + tr(a.route)).join('<br>') + '</p>').join('')}`;
}
function show(title, body) {
  pause();
  dialog.innerHTML =
    '<div class="dialog-title"><h2 id="dialog-title">' +
    title +
    '</h2>' +
    square('dismiss', 'close', l('Close', '关闭')) +
    '</div><div class="dialog-body">' +
    body +
    '</div>';
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}
const keys = ['normal', 'cut', 'mine', 'best', 'busy'];
function platforms(key, all) {
  const { queues } = snapshot(data[key].events, time);
  const list = Object.values(stops)
    .filter((s) => all || queues[s.id])
    .sort(
      (a, b) => (queues[b.id]?.length || 0) - (queues[a.id]?.length || 0) || a.name.localeCompare(b.name),
    );
  show(
    all ? l('All platforms', '全部站台') : l('Waiting now', '正在等候'),
    '<p>' +
      clock(time, true) +
      ' · ' +
      tr(key) +
      '</p>' +
      (all
        ? '<input type="search" id="find" placeholder="' +
          l('Search by stop or platform ID', '搜索站名或站台编号') +
          '" aria-label="' +
          l('Search stops', '搜索站点') +
          '">'
        : '') +
      (list.length
        ? list
            .map(
              (s) =>
                '<button class="stopline" data-act="stop" data-id="' +
                s.id +
                '" data-key="' +
                key +
                '">' +
                tag(s.routes[0]) +
                '<span>' +
                esc(s.name) +
                '<small>' +
                l('Platform ', '站台 ') +
                s.id +
                '</small></span><b>' +
                (queues[s.id]?.length || 0) +
                '</b>' +
                icon('right', 15) +
                '</button>',
            )
            .join('')
        : '<p>' + l('No one is waiting at this time.', '当前无人等候。') + '</p>') +
      (all
        ? ''
        : btn('stops', 'list', l('View all platforms', '查看全部站台'), 'link', 'data-key="' + key + '"')),
  );
  if (all)
    $('#find').oninput = (e) => {
      for (const row of dialog.querySelectorAll('.stopline'))
        row.hidden = !row.textContent.toLowerCase().includes(e.target.value.trim().toLowerCase());
    };
}
function platform(id, key) {
  const r = data[key],
    s = stops[id],
    waiting = snapshot(r.events, time).queues[id] || [];
  const alt = Object.values(stops).filter((t) => t.id !== id && t.parent && t.parent === s.parent);
  const from = data.people.filter((p) => p.from === id && !waiting.includes(p.id)).map((p) => p.id);
  const people = (ids) =>
    ids
      .map(
        (pid) =>
          '<button data-act="ride" data-key="' +
          key +
          '" data-id="' +
          pid +
          '" class="person">' +
          pid +
          '</button>',
      )
      .join('');
  show(
    esc(s.name),
    `
    <p>${tag(s.routes[0])} ${l('Platform', '站台')} ${id} · ${s.lat.toFixed(5)}, ${s.lon.toFixed(5)}</p>
    ${alt.map((t) => btn('stop', 'compare', l('Other platform ', '其他站台 ') + t.id, 'link', 'data-id="' + t.id + '" data-key="' + key + '"')).join('')}
    <h3>${waiting.length} ${l('waiting at', '人等候于')} ${clock(time, true)}</h3><p>${tr(key)} · ${l('Select a passenger for their itinerary.', '选择一位乘客查看行程。')}</p>
    <div class="people">${people(waiting)}</div>
    <h3>${l('On time from this platform', '从本站出发的准时人数')}</h3>
    ${keys
      .map((k) => {
        const group = data[k].stats.byStop[id];
        return (
          '<div class="stopstats"><span>' +
          tr(k) +
          '</span><strong>' +
          (group ? group.onTime + ' / ' + group.total : '—') +
          '</strong><span>' +
          (group ? mins(group.meanWait) + l(' wait', ' 等候') : '—') +
          '</span></div>'
        );
      })
      .join('')}
    ${from.length ? '<h3>' + l('Others starting here', '从这里出发的其他乘客') + '</h3><div class="people">' + people(from) + '</div>' : ''}
    ${btn('stops', 'list', l('All platforms', '全部站台'), 'link', 'data-key="' + key + '"')}`,
  );
}
function itinerary(id, key) {
  const p = data.people.find((e) => e.id === id);
  const events = data[key].events.filter((e) => e.id === id);
  function describe(e) {
    const service = e.trip?.startsWith('bus-')
      ? busName(e.trip.split('-')[1])
      : l('Tram ', '电车 ') + e.route;
    const here = esc(short(e.stop));
    switch (e.action) {
      case 'start':
        return l('Start at ', '从这里出发 · ') + here;
      case 'queue':
        return e.trip
          ? l('Wait for ', '等候 ') + service + ' · ' + here
          : l('No remaining service at ', '已无后续班次 · ') + here;
      case 'walk':
        return (
          l('Walk to ', '步行至 ') +
          esc(short(e.to)) +
          ' #' +
          e.to +
          ' · ' +
          mins(e.until - e.time) +
          (e.assumed ? l(' (assumed)', '（估算）') : l(' (GTFS pathway)', '（GTFS 步道）'))
        );
      case 'board':
        return l('Board ', '上车 · ') + service + ' → ' + esc(short(e.to));
      case 'alight':
        return l('Alight at ', '下车 · ') + here;
      case 'arrive':
        return (e.onTime ? l('On time', '准时到达') : l('Late arrival', '延误到达')) + ' · ' + here;
      case 'full':
        return service + l(' full · Replan', ' 已满 · 重新规划');
      case 'missed':
        return l('Missed ', '错过 ') + service + l(' · Replan', ' · 重新规划');
      case 'withdraw':
        return l('Withdrew', '放弃出行');
    }
  }
  show(
    l('Passenger ', '乘客 ') + id,
    `
    <p>${esc(short(p.from))} → ${esc(short(p.to))}<br>${l('Deadline', '截止时间')} ${clock(p.deadline, true)} · ${tr(profile)}</p>
    ${chooser('journey', l('Journey scenario', '行程场景'), keys.map((k) => option(k, tr(k), k === key)).join(''))}
    <ol class="itinerary">${events
      .map(
        (e) => `<li class="${e.action}"><time>${clock(e.time, true)}</time><div>${describe(e)}
    ${['board', 'alight', 'missed'].includes(e.action) ? '<small>' + esc(e.trip) + ' · ' + l('call ', '停站序号 ') + e.seq + '</small>' : ''}</div></li>`,
      )
      .join('')}</ol>
    ${events.at(-1).action === 'arrive' ? '' : '<p>' + l('Still travelling or waiting at 09:30.', '09:30 仍在途中或等候。') + '</p>'}
    ${btn('stop', 'pin', l('Origin platform ', '出发站台 ') + p.from, 'link', 'data-id="' + p.from + '" data-key="' + key + '"')}`,
  );
  $('#journey').onchange = (e) => {
    itinerary(id, e.target.value);
    $('#journey').focus();
  };
}
function help() {
  show(
    l('How it works', '模拟说明'),
    `
  <p>${l('Close the section between Melbourne Central and Flinders Street Station to interrupt tram 6. The map rewinds to a simulated morning under that closure. Dark numbers count people in a queue.', '封闭墨尔本中央站与弗林德斯街站之间的 6 路电车路段，重新播放封闭后的早晨。深色数字显示排队人数。')}</p>
  <p>${l('Choose each bus route and departure. Compare plans replays both options with the same passengers and tram delays. Tap a queue or a platform to inspect any journey. Select a tram number to isolate its route.', '选择每辆巴士的路线和发车时间。比较方案使用相同乘客及延误进行回放。点选队列或站台查看个人行程。选择线路编号可单独查看该线路。')}</p>
  <p>${l('Use Space to play or pause, ← and → to skip a minute, and + or − to zoom a focused map. Press Escape to dismiss this panel.', '空格键播放或暂停，方向键前后跳转一分钟，聚焦地图后按 + 或 − 缩放，Esc 关闭面板。')}</p>
  ${btn('stops', 'list', l('Browse all platforms', '浏览全部站台'), 'link')}
  <details><summary>${l('Model and assumptions', '模型及假设')}</summary>${assumptions()}</details>`,
  );
}
function render(keep = false) {
  const state = keep ? maps.map((m) => ({ zoom: m.zoom, dx: m.dx, dy: m.dy })) : [];
  const focus = keep ? document.activeElement : null;
  const open = keep ? [...document.querySelectorAll('.outcomes details')].map((d) => d.open) : [];
  maps.forEach((m) => m.destroy());
  document.documentElement.lang = zh ? 'zh-Hans' : 'en';
  app.innerHTML =
    header() +
    `<main class="wrap"><div class="headline">
    <h1>${l('One line is down. <span>Where do two buses go?</span>', '一条电车线路中断，<span>两辆巴士怎么调度？</span>')}</h1>
    ${btn('reset', 'reset', l('Reset', '重置'), 'reset', 'aria-label="' + l('Reset', '重置') + '"')}
    </div><div class="layout">${mapPanel()}${controls()}</div>
    ${metrics()}<div class="context"><span>${icon('info', 15)}${l('Tap a stop or queue to follow a passenger.', '点选车站或队列跟踪乘客。')}</span>
    ${btn('stops', 'list', l('Browse platforms', '浏览站台'), 'plain')}</div>
    ${outcomes()}</main>`;
  maps = [...document.querySelectorAll('canvas')].map((el, i) => {
    const key = el.dataset.map;
    const m = new TransitMap(el, data[key], {
      compact: mode === 'compare',
      closed: closed(),
      zh,
      filter: mode === 'compare' ? null : filter,
      onPick: (id) => platform(id, key),
      onCut: () => (closed() ? help() : action('cut')),
    });
    if (state[i]) Object.assign(m, state[i]);
    return m;
  });
  $('#exercise').ontoggle = (e) => {
    if (e.currentTarget.open) exercise($('#toy'), l, toyIndices);
  };
  if (keep) {
    document.querySelectorAll('.outcomes details').forEach((d, i) => (d.open = !!open[i]));
    const target = focus?.id
      ? document.getElementById(focus.id)
      : focus?.dataset?.act
        ? document.querySelector('[data-act="' + focus.dataset.act + '"]')
        : null;
    target?.focus({ preventScroll: true });
  }
  update();
}
function update() {
  maps.forEach((m) => m.draw(time));
  $('#time').textContent = clock(time);
  $('#scrub').value = Math.floor(time);
  $('#scrub').setAttribute('aria-valuetext', clock(time, true));
  $('#scrub').style.setProperty('--progress', (100 * (time - start)) / (end - start) + '%');
  $('#waiting').textContent = waitCount(data[active()], time);
  if (mode === 'compare')
    for (const k of ['mine', 'best']) $('#waiting-' + k).textContent = waitCount(data[k], time);
}
function playIcon() {
  const b = $('[data-act="play"]');
  b.innerHTML = icon(playing ? 'pause' : 'play', 20);
  b.title = playing ? l('Pause', '暂停') : l('Play', '播放');
  b.setAttribute('aria-label', b.title);
}
function pause() {
  cancelAnimationFrame(raf);
  playing = false;
  playIcon();
}
function frame(now) {
  if (!playing) return;
  if (!anchor) anchor = now;
  if (now - lastFrame >= 48) {
    time = Math.min(end, time + (Math.max(0, Math.min(now - anchor, 300)) * rates[rate]) / 1000);
    anchor = now;
    lastFrame = now;
    update();
    if (time === end) pause();
  }
  if (playing) raf = requestAnimationFrame(frame);
}
function play() {
  if (playing) return;
  if (time >= end) time = start;
  playing = true;
  anchor = 0;
  playIcon();
  raf = requestAnimationFrame(frame);
}
function activate(k, at, animate = false) {
  pause();
  mode = k;
  time = at;
  filter = null;
  render();
  if (animate && !reduced.matches) play();
  if (animate && matchMedia('(max-width:840px)').matches && $('.visual').getBoundingClientRect().top < 80)
    $('.visual').scrollIntoView({ block: 'start' });
}
function download() {
  const file = {
    profile,
    seed: 11,
    settings,
    config,
    search,
    meta: network.meta,
    clockSeconds: Math.floor(time),
    passengers: data.people,
    policies: Object.fromEntries(keys.map((k) => [k, data[k]])),
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(file)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'melbourne-' + profile + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function action(a, args = {}) {
  const key = args.key || active();
  switch (a) {
    case 'lang':
      zh = !zh;
      render(true);
      break;
    case 'reset':
      toyIndices = [0, 0];
      profile = 'peak';
      plan = structuredClone(visitor);
      data = study(profile, plan);
      rate = 1;
      activate('normal', start + 900);
      break;
    case 'cut':
      activate('cut', start + 840, true);
      break;
    case 'open':
      activate('normal', start + 900);
      break;
    case 'compare':
      activate(mode === 'compare' ? 'mine' : 'compare', start + 660, true);
      break;
    case 'play':
      if (playing) pause();
      else play();
      break;
    case 'speed':
      rate = (rate + 1) % rates.length;
      $('[data-act="speed"]').innerHTML = icon('fast') + rates[rate] + '×';
      break;
    case 'home':
    case 'in':
    case 'out':
      maps.forEach((m) => m.adjust(a === 'home' ? 0 : a === 'in' ? 1 : -1));
      break;
    case 'filter':
      filter = filter === args.route ? null : args.route;
      render(true);
      break;
    case 'dismiss':
      dialog.close();
      break;
    case 'help':
      help();
      break;
    case 'stops':
    case 'queues':
      platforms(key, a === 'stops');
      break;
    case 'cutoff':
      time = end;
      update();
      platforms(key, false);
      break;
    case 'worst':
      platform(data[key].stats.worstStop, key);
      break;
    case 'stop':
      platform(args.id, key);
      break;
    case 'ride':
      itinerary(args.id, key);
      break;
    case 'follow':
      itinerary('P012', 'mine');
      break;
    case 'export':
      download();
      break;
    case 'view':
      activate(key, start + 900);
      $('.visual').scrollIntoView({ block: 'start' });
      break;
  }
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (b) action(b.dataset.act, b.dataset);
  if (e.target === dialog && !e.target.closest('.dialog-body')) {
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    if (e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom) dialog.close();
  }
});
app.addEventListener('change', (e) => {
  const { id, value } = e.target;
  if (id === 'profile') {
    profile = value;
    data = study(profile, plan);
    render(true);
    return;
  }
  if (!/^(route|slot)[01]$/.test(id)) return;
  const bus = plan[Number(id.at(-1))];
  if (id.startsWith('route')) bus.route = value;
  else bus.dep = Number(value);
  data.mine = run(data.people, plan);
  if (mode !== 'compare') mode = 'mine';
  if (time > start + 36 * 60 || time < start + 5 * 60) time = start + 15 * 60;
  filter = null;
  render(true);
});
app.addEventListener('input', (e) => {
  if (e.target.id === 'scrub') {
    pause();
    time = Number(e.target.value);
    update();
  }
});
document.addEventListener('keydown', (e) => {
  if (
    dialog.open ||
    e.altKey ||
    e.metaKey ||
    e.ctrlKey ||
    e.target.closest('button,select,input,a,summary')
  )
    return;
  if (e.code === 'Space') {
    e.preventDefault();
    action('play');
  }
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    e.preventDefault();
    pause();
    time = Math.min(end, Math.max(start, time + (e.key === 'ArrowRight' ? 60 : -60)));
    update();
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
});
render();
document.fonts.ready.then(() => maps.forEach((m) => m.prepare()));
