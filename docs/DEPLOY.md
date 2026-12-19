# Publish Melbourne transit

The [source repository](https://github.com/loaff123/melbourne-bus-bridge) uses `main` for code and `gh-pages` for the static demo. The publisher requires an administrator, a clean checkout and a local `HEAD` matching the source commit already pushed to `origin/main`.

## Build and check

Use Node 24.22.3, pnpm 11.25.0, Python 3.12.14, Chromium and the GitHub CLI. Run from the project root in Bash.

```bash
set -euo pipefail
test "$(gh api user --jq .login)" = loaff123
test "$(git remote get-url --push origin)" = https://github.com/loaff123/melbourne-bus-bridge.git
git status --short
git log -1 --format=fuller
python3 -m venv .venv
pnpm install --frozen-lockfile
pnpm test
.venv/bin/python -m unittest discover -s tests -p 'test_*.py'
pnpm build
pnpm test:browser
node scripts/publish.js
```

Review the dry run and the contents of `dist/`. The [publisher](../scripts/publish.js) uses a separate Git tree to put only permitted assets at the branch root. Publish the reviewed site and record both commit IDs.

```bash
node scripts/publish.js --push
git ls-remote origin refs/heads/main refs/heads/gh-pages
```

## Enable Pages once

After `gh-pages` exists, open [Settings → Pages](https://github.com/loaff123/melbourne-bus-bridge/settings/pages). Under **Build and deployment**, choose **Deploy from a branch**, select **gh-pages** and **/ (root)**, then **Save**. GitHub’s [branch publishing guide](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site#publishing-from-a-branch) covers setup and troubleshooting.

## Verify each deployment

Wait for the Pages deployment to finish. Compare the public files with the local build and run the browser checks against the project subpath.

```bash
url=https://loaff123.github.io/melbourne-bus-bridge/
curl -fsSL "$url" | cmp - dist/index.html
curl -fsSL "${url}app.js" | cmp - dist/app.js
BASE_URL="$url" pnpm test:browser
```

In signed-out browsers at 1440×900 and 390×844, follow the README link to the [demo](https://loaff123.github.io/melbourne-bus-bridge/). Check asset responses and console errors. Close the section, change a bus dispatch, compare plans, inspect a queue, switch languages, reset and follow the source link back. Record the browser results with both commit IDs. A branch push alone leaves public access unverified.
