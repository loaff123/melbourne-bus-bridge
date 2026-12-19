const paths = {
  tram: '<path d="m9 2 6 0m-3 0v3M6 22l3-4m9 4-3-4M7 21h10"/><rect x="4.5" y="5" width="15" height="13" rx="3"/><path d="M5 12h14M12 6v6m-4 3h.4m7.2 0h.4"/>',
  bus: '<rect x="4" y="3" width="16" height="16" rx="3"/><path d="M5 7h14M5 13h14M7 20v1m10-1v1M8 16h.3m7.4 0h.3"/>',
  reset: '<path d="M3 4v6h6M3.5 10a8.6 8.6 0 1 1 .8 6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.3"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.2 9a2.85 2.85 0 1 1 4.5 2.4c-1.3.8-1.7 1.3-1.7 2.4m0 3h.01"/>',
  github:
    '<path stroke="none" fill="currentColor" d="M12 .7A11.5 11.5 0 0 0 8.35 23.1c.58.1.79-.25.79-.56v-2.2c-3.22.7-3.9-1.37-3.9-1.37-.53-1.33-1.28-1.68-1.28-1.68-1.06-.72.08-.71.08-.71 1.16.09 1.78 1.19 1.78 1.19 1.04 1.77 2.71 1.26 3.38.96.1-.75.41-1.26.74-1.55-2.57-.3-5.27-1.29-5.27-5.7 0-1.25.45-2.28 1.18-3.09-.12-.3-.51-1.48.12-3.08 0 0 .97-.31 3.18 1.19a11.02 11.02 0 0 1 5.8 0c2.2-1.5 3.17-1.19 3.17-1.19.64 1.6.24 2.78.12 3.08a4.5 4.5 0 0 1 1.19 3.09c0 4.43-2.71 5.4-5.29 5.69.42.36.79 1.07.79 2.16v3.21c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .7"/>',
  external: '<path d="M6 18 18 6M7 6h11v11"/>',
  ban: '<circle cx="12" cy="12" r="9"/><path d="M6 6l12 12"/>',
  compare: '<path d="M3 7h17l-4-4m5 14H4l4 4"/>',
  play: '<path stroke-width="1.5" d="M6.5 4 20 12 6.5 20Z" fill="currentColor"/>',
  pause: '<path stroke-width="4" d="M8 5v14m8-14v14"/>',
  fast: '<path d="m5 6 6 6-6 6m8-12 6 6-6 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  center:
    '<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="2.1"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  right: '<path d="m9 6 6 6-6 6"/>',
  close: '<path d="M6 6l12 12M6 18 18 6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  tick: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  people:
    '<circle cx="9" cy="8" r="3.6"/><path d="M2.5 20v-1c0-3 2.4-4.5 5-4.5h3c2.6 0 5 1.5 5 4.5v1M16 5a3.3 3.3 0 0 1 0 6.3M18 15a4.3 4.3 0 0 1 3.5 4.3v.7"/>',
  pin: '<path d="M20 10c0 5-8 12-8 12s-8-7-8-12a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.8"/>',
  line: '<path d="M5 7v10m14 0V7M5 12h14"/><circle cx="5" cy="5" r="2"/><circle cx="19" cy="19" r="2"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  globe: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
  chart: '<path d="M5 19v-6m7 6V5m7 14V9" stroke-width="3"/>',
  list: '<path d="M9 6h12M9 12h12M9 18h12M3 6h1m-1 6h1m-1 6h1"/>',
  walk: '<circle cx="14" cy="4" r="1.5"/><path d="M6 13l1-4 5-2 4 5 3 1M12 7l-2 7-5 7m5-7 5 2 1 5"/>',
  arrow: '<path d="M3 12h17m-6-6 6 6-6 6"/>',
};
export const icon = (name, w = 18) =>
  '<svg aria-hidden="true" width="' +
  w +
  '" height="' +
  w +
  '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.9">' +
  paths[name] +
  '</svg>';
