import { toyClosed, toyService, toyRiders } from './core/toy.js';
import { dispatch, optimise, legalPlans } from './core/planner.js';
import { simulate } from './core/sim.js';
import { clock } from './model.js';

const legal = legalPlans(toyClosed, toyService);
const choices = [0, 1].map((i) => [...new Map(legal.map((p) => [p[i].route + p[i].dep, p[i]])).values()]);
const direction = (a) => (a.route === 'east' ? 'C → D' : 'D → C');
const assignment = (a) => direction(a) + ' · ' + clock(a.dep);
const drawing = `<svg class="network" viewBox="0 0 340 112" aria-label="A–B–C × D–E, B···F–G–H–D" role="img">
  <path stroke="#295bea" stroke-width="4" d="M22 32 H170 M244 32 H318"/>
  <path stroke="#df3445" stroke-width="3" stroke-dasharray="4 4" d="M184 32 H231"/>
  <path stroke="#df3445" stroke-width="3" d="M202 26l12 12m-12 0 12-12"/>
  <path stroke="#687592" stroke-width="2.5" stroke-dasharray="3 4" d="M96 32V78"/>
  <path stroke="#079575" fill="none" stroke-width="4" d="M96 78H244V32"/>
  ${[...'ABCDEFGH']
    .map((letter, i) => {
      const x = 22 + (i < 5 ? i : i - 4) * 74,
        y = i < 5 ? 32 : 78;
      return (
        '<circle cx="' +
        x +
        '" cy="' +
        y +
        '" r="6" stroke-width="3" fill="white" stroke="' +
        (i < 5 ? '#295bea' : '#079575') +
        '"/><text x="' +
        x +
        '" y="' +
        (i < 5 ? 16 : 102) +
        '" text-anchor="middle" font-weight="650" fill="#253457">' +
        letter +
        '</text>'
      );
    })
    .join('')}
</svg>`;

export function exercise(root, l, indices) {
  const best = optimise(toyClosed, toyService, toyRiders, { limit: Infinity });
  root.innerHTML = `
    <p>${l('Synthetic case · One seat per bus. The tram link between C and D is cut. A 90-second walk joins B to F, but the detour takes too long for these riders. Each bus repeats its run after 6 min 20 s, including turns and the empty return.', '合成示例 · 每辆巴士仅有一个座位。C 和 D 之间的电车中断。B 到 F 可步行 90 秒换乘，但绕行会迟到。每辆巴士在 6 分 20 秒后再次发车，已计入调头和空驶。')}</p>
    <div class="exercise">
      <div>${drawing}
        <div class="mini-inputs">${choices
          .map(
            (opts, i) => `<label>${l('Bus ', '巴士 ')}${i + 1}
          <select id="toy${i}">${opts.map((a, j) => '<option value="' + j + '"' + (indices[i] === j ? ' selected' : '') + '>' + assignment(a) + '</option>').join('')}</select></label>`,
          )
          .join('')}
        </div>
      </div>
      <div><div class="mini-results" aria-live="polite"></div>
        <p>${l('Exact best across all ' + best.total + ' pairs', '穷举全部 ' + best.total + ' 种组合的最优解')}<br><strong>${best.plan.map(assignment).join(' / ')}</strong></p>
      </div>
    </div>`;
  function compute() {
    const plan = choices.map((opts, i) => opts[indices[i]]);
    const { network } = dispatch(toyClosed, toyService, plan);
    const { stats, events } = simulate(network, toyRiders);
    root.querySelector('.mini-results').innerHTML = `
      <strong id="toy-score">${stats.onTime} / 4 ${l('on time', '准时')} · ${stats.waitSeconds} ${l('s total wait', '秒总等候')}</strong>
      <table><thead><tr>${[l('Rider', '乘客'), l('Start', '出发'), l('Due', '截止'), l('Arrival', '到达')].map((s) => '<th>' + s + '</th>').join('')}</tr></thead>
        <tbody>${toyRiders
          .map((p) => {
            const e = events.find((e) => e.id === p.id && e.action === 'arrive');
            return (
              '<tr><td>' +
              p.id +
              '</td><td>' +
              clock(p.start, true) +
              '</td><td>' +
              clock(p.deadline, true) +
              '</td><td>' +
              (e ? clock(e.time, true) : '—') +
              ' ' +
              (e?.onTime ? '✓' : '×') +
              '</td></tr>'
            );
          })
          .join('')}</tbody>
      </table>`;
  }
  root.querySelectorAll('select').forEach((input, i) => {
    input.onchange = () => {
      indices[i] = Number(input.value);
      compute();
    };
  });
  compute();
}
