import network from '../data/gtfs.json';
import { simulate, snapshot } from './core/sim.js';
import { dispatch, busiestFirst, optimise } from './core/planner.js';
import { settings, closeSection, config, demand, forecast, visitor, limit } from './core/scenario.js';

export { network, config, visitor, settings, snapshot };
export const stops = Object.fromEntries(network.stops.map((s) => [s.id, s]));
export const short = (id) =>
  stops[id].name.split('/')[0].replace(' Street Station', ' St').replace(' Station', '');
export function clock(t, seconds = false) {
  const pad = (n) => String(Math.floor(n)).padStart(2, '0');
  return pad(t / 3600) + ':' + pad((t % 3600) / 60) + (seconds ? ':' + pad(t % 60) : '');
}
export const closed = closeSection(network);
const predictive = forecast(network);
const pick = optimise(closed, config, predictive, { limit, capacity: settings.capacity });
export const suggested = pick.plan;
export const busiest = busiestFirst(closed, config, predictive);
export const search = { evaluated: pick.evaluated, legal: pick.total, approximate: !pick.exact };
export function run(people, plan) {
  const before = performance.now();
  const base = plan
    ? dispatch(closed, config, plan)
    : { network: plan === null ? network : closed, timelines: [], emptySeconds: 0 };
  const result = simulate(base.network, people, settings);
  return { ...base, ...result, plan, runtimeMs: performance.now() - before };
}
export function study(profile, plan) {
  const people = demand(network, { profile });
  return {
    people,
    normal: run(people, null),
    cut: run(people, false),
    busy: run(people, busiest),
    best: run(people, suggested),
    mine: run(people, plan),
  };
}
