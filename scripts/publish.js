// Build a separate static Git tree without changing the checkout or its index.
// No remote write happens without --push, and no history is rewritten.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, lstatSync, readFileSync } from 'node:fs';

const repo = 'loaff123/melbourne-bus-bridge',
  ref = 'refs/heads/gh-pages';
const cmd = (name, args, input) => execFileSync(name, args, { encoding: 'utf8', input }).trim();
const git = (...args) => cmd('git', args);
const api = (path) => JSON.parse(cmd('gh', ['api', path]));
const files = [
  '.nojekyll',
  'app.js',
  'index.html',
  'inter-LICENSE.txt',
  'inter.woff2',
  'map-source.txt',
  'streets.json',
  'style.css',
  'tram.svg',
];
const push = process.argv[2] === '--push';
assert.ok(process.argv.length === (push ? 3 : 2), 'Usage: node scripts/publish.js [--push]');
assert.equal(api('user').login, 'loaff123');
const info = api('repos/' + repo);
assert.ok(
  info.full_name === repo &&
    info.visibility === 'public' &&
    info.permissions.push &&
    info.permissions.admin,
);
for (const arg of [[], ['--push']])
  assert.equal(git('remote', 'get-url', ...arg, 'origin'), 'https://github.com/' + repo + '.git');
const source = git('rev-parse', 'HEAD');
assert.equal(
  git('ls-remote', 'origin', 'refs/heads/main').split(/\s+/)[0],
  source,
  'Push and verify the source first',
);
assert.equal(git('status', '--porcelain'), '', 'Source checkout has local changes');
assert.deepEqual(readdirSync('dist').sort(), files);
const before = files.map((f) => readFileSync('dist/' + f));
cmd('node', ['scripts/build.js']);
const records = files.map((f, i) => {
  assert.ok(lstatSync('dist/' + f).isFile());
  const data = readFileSync('dist/' + f);
  assert.ok(data.equals(before[i]), 'Build changed: ' + f);
  const blob = cmd('git', ['hash-object', '-w', '--stdin'], data);
  return '100644 blob ' + blob + '\t' + f;
});
const tree = cmd('git', ['mktree'], records.join('\n') + '\n');
console.log(git('ls-tree', '-l', tree));
const previous = git('ls-remote', 'origin', ref).split(/\s+/)[0];
if (previous) {
  git('fetch', '--no-tags', 'origin', ref);
  assert.equal(git('rev-parse', 'FETCH_HEAD'), previous);
  assert.match(
    git('log', '-1', '--format=%s', previous),
    /^Static Melbourne transit site from [a-f0-9]{40}$/,
    'Review unfamiliar branch history',
  );
  if (git('rev-parse', previous + '^{tree}') === tree) {
    console.log('Identical site already published to gh-pages at', previous);
    process.exit(0);
  }
}
console.log('Source', source, '\nPages tree', tree, '\nParent', previous || '(new branch)');
if (push) {
  const commit = git(
    'commit-tree',
    tree,
    ...(previous ? ['-p', previous] : []),
    '-m',
    'Static Melbourne transit site from ' + source,
  );
  git('push', 'origin', commit + ':' + ref);
  assert.equal(git('ls-remote', 'origin', ref).split(/\s+/)[0], commit);
  console.log('gh-pages branch verified at', commit, '— verify the public site separately.');
} else console.log('Dry run only. Review the files before publishing with --push.');
