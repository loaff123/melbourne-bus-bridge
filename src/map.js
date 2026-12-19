import geo from '../data/streets.json';
import { network, stops, snapshot } from './model.js';
import { section } from './core/scenario.js';
import { icon } from './icons.js';

export const colors = { 6: '#285aea', 11: '#079575', 57: '#ec8b13', 75: '#824bd9', 86: '#da4c87' };
const red = '#e33844';
const chips = {};
for (const key of ['tram', 'bus', 'people']) {
  const img = new Image();
  img.src =
    'data:image/svg+xml,' +
    encodeURIComponent(
      icon(key, 48)
        .replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')
        .replaceAll('currentColor', 'white'),
    );
  chips[key] = img;
}
const layers = {};
for (const name of ['water', 'parks', 'buildings', 'rail', 'major', 'minor', 'lanes']) {
  const shape = new Path2D();
  for (const path of geo[name]) {
    path.forEach(([lon, lat], i) =>
      shape[i === 0 ? 'moveTo' : 'lineTo']((lon - 144.964) * 10000, (-37.8145 - lat) * 12660),
    );
  }
  layers[name] = shape;
}
const routePoints = {};
for (const route of network.meta.routes) {
  const runs = network.trips.filter((t) => t.route === route && t.direction === '0');
  const main = runs.sort((a, b) => b.calls.length - a.calls.length)[0];
  routePoints[route] = main.calls.map((c) => c.stop);
}
const marks = [
  [144.9552, -37.8102, 'Flagstaff\nGardens', 0, 'park'],
  [144.9711, -37.8051, 'Carlton Gardens', 0, 'park'],
  [144.9807, -37.8131, 'Fitzroy\nGardens', 0, 'park'],
  [144.9595, -37.8209, 'Yarra River', -0.32, 'water'],
  [144.96, -37.8237, 'SOUTHBANK', 0, 'area'],
  [144.9469, -37.8171, 'DOCKLANDS', 0, 'area'],
  [144.9733, -37.8188, 'Federation Sq', 0, 'place'],
  [144.9496, -37.8185, 'Southern\nCross', 0, 'place'],
  [144.9768, -37.8111, 'Parliament', 0, 'place'],
  [144.955, -37.8074, 'Queen Victoria\nMarket', 0, 'place'],
  [144.9649, -37.8073, 'RMIT', 0, 'place'],
  [144.9756, -37.8207, 'Alexandra Gardens', -0.23, 'park'],
  [144.95383, -37.8122, 'King St', 1.19, 'road'],
  [144.9687, -37.81035, 'Lonsdale St', -0.355, 'road'],
  [144.967, -37.8086, 'La Trobe St', -0.35, 'road'],
  [144.95985, -37.8133, 'Queen St', 1.2, 'road'],
];
const paint = { park: '#578167', water: '#3a89ac', area: '#788796', place: '#425367', road: '#778493' };
const nameStyle = {
  park: 'italic 500 12px',
  water: 'italic 550 14px',
  area: '650 12px',
  place: '570 12px',
  road: '500 10px',
};

function path(c, pts, color, width, dash = []) {
  c.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? c.moveTo(x, y) : c.lineTo(x, y)));
  c.lineWidth = width;
  c.strokeStyle = color;
  c.setLineDash(dash);
  c.stroke();
  c.setLineDash([]);
}
function pill(c, x, y, w, h, r, fill, outline, line = 1.5) {
  c.fillStyle = fill;
  c.beginPath();
  c.roundRect(x - w / 2, y - h / 2, w, h, r);
  c.fill();
  if (outline) {
    c.strokeStyle = outline;
    c.lineWidth = line;
    c.stroke();
  }
}
function label(c, x, y, txt, color, style, align = 'center', stroke = 0, halo = '#ffffffed') {
  c.textAlign = align;
  c.textBaseline = 'middle';
  c.font = style + ' Inter, sans-serif';
  c.fillStyle = color;
  if (stroke) {
    c.strokeStyle = halo;
    c.lineWidth = stroke;
    c.strokeText(txt, x, y);
  }
  c.fillText(txt, x, y);
}
function terrain(c, ox, oy, scale, w, h) {
  c.save();
  c.fillStyle = '#edf0f3';
  c.fillRect(0, 0, w, h);
  c.translate(ox, oy);
  c.scale(scale / 10000, scale / 10000);
  for (const [name, color] of [
    ['buildings', '#e2e7ec'],
    ['parks', '#cbe9cf'],
    ['water', '#a5d9f5'],
  ]) {
    c.fillStyle = color;
    c.fill(layers[name]);
  }
  for (const [name, color, size] of [
    ['rail', '#d1d7df', 0.7],
    ['lanes', '#fafbfd', 1.8],
    ['minor', '#fff', 3.1],
    ['major', '#fff', 5.5],
  ]) {
    c.lineWidth = (size * Math.pow(25000 / scale, 0.55)) / 2.5;
    c.strokeStyle = color;
    c.stroke(layers[name]);
  }
  c.restore();
}
const mix = (a, b, f) => [a[0] * (1 - f) + b[0] * f, a[1] * (1 - f) + b[1] * f];
const overlap = (a, b) =>
  Math.abs(a.x - b.x) < (a.w + b.w) / 2 + 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2 + 2;
export class TransitMap {
  constructor(canvas, run, { closed = false, compact = false, zh = false, onPick, onCut, filter = null }) {
    Object.assign(this, { canvas, run, closed, compact, zh, onPick, onCut, filter });
    this.zoom = 1;
    this.dx = 0;
    this.dy = 0;
    this.time = network.meta.start;
    this.base = document.createElement('canvas');
    this.bind();
    this.resize = new ResizeObserver(() => this.prepare());
    this.resize.observe(canvas);
  }
  destroy() {
    this.resize.disconnect();
  }
  bind() {
    const el = this.canvas;
    let drag;
    const point = (e) => {
      const r = el.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    const pick = (x, y) =>
      this.hits.find((o) => Math.abs(x - o.x) <= o.w / 2 + 3 && Math.abs(y - o.y) <= o.h / 2 + 3);
    el.onpointerdown = (e) => {
      el.setPointerCapture(e.pointerId);
      drag = { p: point(e), x: this.dx, y: this.dy };
    };
    el.onpointermove = (e) => {
      const [x, y] = point(e);
      if (!drag) {
        el.style.cursor = pick(x, y) ? 'pointer' : 'grab';
        return;
      }
      if (Math.hypot(x - drag.p[0], y - drag.p[1]) > 6) drag.moved = true;
      if (!drag.moved) return;
      el.style.cursor = 'grabbing';
      this.dx = drag.x + x - drag.p[0];
      this.dy = drag.y + y - drag.p[1];
      this.prepare();
    };
    el.onpointercancel = () => (drag = null);
    el.onpointerup = (e) => {
      const hit = pick(...point(e));
      if (drag && !drag.moved && hit) {
        if (hit.cut) this.onCut();
        else this.onPick(hit.id);
      }
      drag = null;
      el.style.cursor = 'grab';
    };
    el.onkeydown = (e) => {
      if (['+', '=', '-', '0'].includes(e.key)) {
        this.adjust(e.key === '0' ? 0 : e.key === '-' ? -1 : 1);
        e.preventDefault();
      }
    };
  }
  adjust(step) {
    const prev = this.zoom;
    this.zoom = step === 0 ? 1 : Math.max(0.82, Math.min(5, this.zoom * (step > 0 ? 1.36 : 1 / 1.36)));
    this.dx = step ? (this.dx * this.zoom) / prev : 0;
    this.dy = step ? (this.dy * this.zoom) / prev : 0;
    this.prepare();
  }
  prepare() {
    const { canvas, base, compact, closed, zoom, zh } = this;
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (w === 0 || h === 0) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    this.ratio = ratio;
    this.w = w;
    this.h = h;
    canvas.width = base.width = Math.round(w * ratio);
    canvas.height = base.height = Math.round(h * ratio);
    const c = base.getContext('2d');
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.lineJoin = 'round';
    c.lineCap = 'round';
    const small = w < 545;
    const scale =
      zoom * Math.min(w / (compact ? 0.016 : small ? 0.03 : 0.036), h / (compact ? 0.021 : 0.026));
    this.dx = Math.max(-0.014 * scale, Math.min(0.014 * scale, this.dx));
    this.dy = Math.max(-0.011 * scale, Math.min(0.011 * scale, this.dy));
    const ox = w * 0.5 + this.dx,
      oy = h * 0.485 + this.dy;
    const xy = (lon, lat) => [ox + (lon - 144.964) * scale, oy + (-37.8145 - lat) * scale * 1.266];
    const pos = (this.pos = (id) => xy(stops[id].lon, stops[id].lat));
    terrain(c, ox, oy, scale, w, h);
    for (const [lon, lat, text, angle, type] of marks) {
      if (small && (type === 'road' || type === 'area' || type === 'place')) continue;
      if (w < 300 && type !== 'water') continue;
      const [x, y] = xy(lon, lat);
      if (x < 50 || x > w - 50 || y < 10 || y > h - 15) continue;
      if (
        !small &&
        type !== 'area' &&
        type !== 'water' &&
        scale < 19100 &&
        /La Trobe|Lonsdale|Federation|Queen Victoria|Parliament/.test(text)
      )
        continue;
      c.save();
      c.translate(x, y);
      c.rotate(angle);
      const lines = text.split('\n');
      if (type === 'area') c.letterSpacing = '1.8px';
      lines.forEach((l, i) =>
        label(
          c,
          0,
          (i - (lines.length - 1) / 2) * 14,
          l,
          paint[type],
          nameStyle[type],
          'center',
          type === 'water' ? 0 : 2.8,
          '#ffffff98',
        ),
      );
      c.restore();
    }
    const thick = small ? 3.5 : 5;
    this.fixed = [];
    this.staticBoxes = [];
    const all = network.meta.routes;
    const shown = (r) => !this.filter || this.filter === r;
    const line = (r, pts) => {
      c.globalAlpha = shown(r) ? 1 : 0.13;
      path(c, pts, '#fff', thick + 3);
      path(c, pts, colors[r], thick);
      c.globalAlpha = 1;
    };
    for (const r of ['75', '11', '86', '57', '6']) {
      const ids = routePoints[r];
      line(r, ids.map(pos));
      if (r === '6' && shown(r)) {
        const pts = section[0].map(pos);
        path(c, pts, closed ? '#fff' : '#ffbcc7a0', thick + 8);
        if (!closed) path(c, pts, 'white', thick + 2);
        path(c, pts, red, thick + 1, [8, 8]);
      }
    }
    // At overview scale use the outbound alignment. The inbound platforms
    // separate as you zoom in. The platform picker always lists both.
    for (const s of network.stops) {
      const r = s.routes[0];
      if (!shown(r)) continue;
      const [x, y] = pos(s.id);
      if (!routePoints[r].includes(s.id) && zoom < 1.6) continue;
      const dot = small ? 6.4 : 8.7;
      const danger = section.flat().includes(s.id);
      const d = danger && ['19685', '19689', '19495', '19499'].includes(s.id) ? dot + 6 : dot;
      pill(c, x, y, d, d, d / 2, '#fff', danger ? red : colors[r], d > 10 ? 3 : 2.1);
      this.fixed.push({ id: s.id, x, y, w: 16, h: 16 });
    }
    for (const [route, id, dx, dy] of [
      ['6', '19693', -23, 3],
      ['6', '19684', 23, 0],
      ['57', '17856', -23, 17],
      ['57', '17850', -23, 11],
      ['75', '21231', 0, 20],
      ['75', '18092', 4, 19],
      ['11', '43477', -23, -4],
      ['11', '18006', 26, -2],
      ['86', '18192', -22, 0],
      ['86', '17894', -24, 5],
    ]) {
      if (!shown(route)) continue;
      if (small && ['19693', '21231', '43477', '17894', '17856'].includes(id)) continue;
      let [x, y] = pos(id);
      x += dx;
      y += dy;
      if (w < 300 || x < 18 || y < 12 || x > w - 18 || y > h - 12 || (small && x > w - 60 && y < 130))
        continue;
      const width = small ? 24 : 29;
      pill(c, x, y, width, small ? 17 : 20, 6, colors[route], 'white');
      label(c, x, y + 1, route, '#fff', small ? '720 10.5px' : '730 12.5px');
      this.staticBoxes.push({ x, y, w: width, h: 20 });
    }
    if (shown('6')) {
      for (const [id, text] of [
        ['19689', small ? 'Melb. Central' : 'Melbourne Central'],
        ['19685', small ? 'Flinders St' : 'Flinders Street Station'],
      ]) {
        const [x, y] = pos(id);
        if (compact && w < 300) continue;
        label(
          c,
          x + (compact ? 22 : 13),
          y - (compact ? 12 : 6),
          text,
          '#202e47',
          small ? '680 11px' : '680 14px',
          'left',
          4.5,
        );
      }
      const [a, b] = mix(pos('19686'), pos('19687'), 0.5);
      if (!compact && zoom < 2 && a < w - 50) {
        const txt = closed ? (zh ? '路段封闭' : 'Section closed') : zh ? '拟封闭路段' : 'Proposed closure';
        const wide = (zh ? 102 : small ? 135 : 159) - (closed ? 12 : 0),
          x = a + wide / 2 + (small ? 10 : 20),
          y = b - 11;
        path(
          c,
          [
            [a, b],
            [x, y],
          ],
          red,
          1.6,
        );
        c.save();
        c.shadowColor = '#35263728';
        c.shadowBlur = 10;
        c.shadowOffsetY = 3;
        pill(c, x, y, wide, small ? 30 : 36, 9, '#fff', red, 1.4);
        c.restore();
        pill(c, x - wide / 2 + 17, y, 16, 16, 8, red);
        path(
          c,
          [
            [x - wide / 2 + 13, y],
            [x - wide / 2 + 21, y],
          ],
          'white',
          2.2,
        );
        label(c, x + 10, y + 0.5, txt, '#c12032', small ? '680 11px' : '660 13px');
        this.fixed.unshift({ x, y, w: wide, h: 36, cut: true });
        this.staticBoxes.push(this.fixed[0]);
      }
    }
    this.draw(this.time);
  }
  draw(time) {
    this.time = time;
    if (!this.w) return;
    const { w, h, canvas, base, ratio, run, pos, compact, closed } = this;
    const c = canvas.getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.drawImage(base, 0, 0);
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.lineCap = 'round';
    c.lineJoin = 'round';
    const used = this.staticBoxes.slice();
    this.hits = this.fixed.slice();
    const small = w < 545;
    function badge(key, x, y, size, color) {
      c.save();
      c.shadowColor = '#15295040';
      c.shadowBlur = 5;
      c.shadowOffsetY = 2;
      pill(c, x, y, size, size, 7, color, 'white', 1.8);
      c.restore();
      if (chips[key].naturalWidth)
        c.drawImage(chips[key], x - size * 0.35, y - size * 0.35, size * 0.7, size * 0.7);
    }
    // Vehicles move between timed calls. A subset of icons is decluttered.
    for (const t of run.network.trips) {
      if (t.mode === 'bus' || (this.filter && this.filter !== t.route)) continue;
      const now = time - run.delays[t.id],
        calls = t.calls;
      if (now < calls[0].arr || now >= calls.at(-1).dep) continue;
      let k = 1;
      while (k < calls.length - 1 && calls[k].dep <= now) k++;
      const a = calls[k - 1],
        b = calls[k];
      const [x, y] = mix(pos(a.stop), pos(b.stop), Math.min(1, (now - a.dep) / Math.max(1, b.arr - a.dep)));
      if (w < 300 || x < 13 || y < 13 || x > w - 13 || y > h - 13) continue;
      if (
        ['19689', '19685'].some((id) => {
          const [a, b] = pos(id);
          return x > a + 2 && x < a + (small ? 101 : 178) && Math.abs(y - b + 7) < 19;
        })
      )
        continue;
      const box = { x, y, w: small ? 43 : 57, h: small ? 37 : 48 };
      if (used.some((p) => overlap(p, box))) continue;
      if (!compact && x > w * 0.54 && x < w * 0.77 && y > h * 0.2 && y < h * 0.7 && !this.filter) continue;
      used.push(box);
      badge('tram', x, y, small ? 19 : 25, colors[t.route]);
    }
    for (const timeline of run.timelines) {
      const leg = timeline.find((e) => e.start <= time && time < e.end);
      if (!leg || leg.type === 'empty' || leg.type === 'turnaround') continue;
      const [x, y] = mix(pos(leg.from), pos(leg.to), (time - leg.start) / (leg.end - leg.start));
      badge('bus', x, y, small ? 23 : 30, '#1e2b49');
      pill(c, x + 10, y - 10, 14, 14, 7, '#fff', '#172343', 1);
      label(c, x + 10, y - 9, String(leg.bus), '#172343', '760 10px');
    }
    const { queues } = snapshot(run.events, time);
    this.queues = queues;
    if (closed) {
      const placed = [];
      for (const [id, ids] of Object.entries(queues).sort((a, b) => b[1].length - a[1].length)) {
        if (this.filter && !stops[id].routes.includes(this.filter)) continue;
        const [a, b] = pos(id);
        if (
          a < 0 ||
          b < 0 ||
          a > w ||
          b > h ||
          (ids.length < 3 && this.zoom < 1.25 && Object.keys(queues).length > 4)
        )
          continue;
        const width = ids.length > 9 ? 46 : 38;
        if (w < 300 && ids.length < 5 && Object.keys(queues).length > 3) continue;
        const choices = [
          [-32, -26],
          [32, -26],
          [-32, 27],
          [32, 27],
          [0, -42],
          [0, 42],
        ];
        const mark = choices
          .map(([dx, dy]) => ({ id, x: a + dx, y: b + dy, w: width, h: 24 }))
          .find(
            (p) =>
              p.x > width / 2 &&
              p.x < w - width / 2 &&
              p.y > 13 &&
              p.y < h - 13 &&
              ![...placed, ...this.staticBoxes.filter((v) => v.cut)].some((q) => overlap(p, q)),
          );
        if (!mark) continue;
        const { x, y } = mark;
        path(
          c,
          [
            [a, b],
            [x, y],
          ],
          '#18233c',
          1.6,
        );
        pill(c, x, y, width, 25, 12, '#18233c', '#fff', 1.5);
        if (chips.people.naturalWidth) c.drawImage(chips.people, x - width / 2 + 6, y - 7, 14, 14);
        label(c, x + 7, y + 1, String(ids.length), 'white', '720 12px');
        this.hits.unshift(mark);
        placed.push(mark);
      }
    }
  }
}
