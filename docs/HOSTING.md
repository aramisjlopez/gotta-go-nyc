# Run your own copy

For another city, a fork, or the real site. Everything here fits in free plans.

You need [Node 24](https://nodejs.org) and a fork of the repo. Each step works without the ones after it.

## 1. Any web host

```sh
npm install
npm run build
```

`dist/` is the whole site. Put it anywhere that serves files. If it lives in a folder, say so when you build:

```sh
BASE_PATH=/gotta-go-nyc/ npm run build
```

There is no server behind it. Reports lead to the GitHub form instead.

## 2. The open data feed

GitHub Pages serves the list as files, and phones look there for a newer one.

1. In **Settings > Pages**, set the source to **GitHub Actions**.
2. In a fork, go to **Settings > Secrets and variables > Actions > Variables** and add `PUBLISH` with the value `yes`.
3. Run the workflow **Publish** once from the **Actions** tab. After that it runs by itself.

The address of the feed is in `src/lib/data.ts`. If it changes, change `connect-src` in `public/_headers` too. A test reminds
you.

## 3. Cloudflare Pages, with reports

The site itself, plus the small API for "It was closed". You need a free Cloudflare account.

**The first time, from your own machine:**

```sh
npx wrangler@4 login

# 1. The storage for reports. It has no public address.
npx wrangler@4 deploy --config workers/reports/wrangler.toml

# 2. The site. "gottagonyc" becomes gottagonyc.pages.dev, so pick your own name here and in wrangler.toml.
npx wrangler@4 pages project create gottagonyc --production-branch main
npm run build
npx wrangler@4 pages deploy --branch main
```

The order matters: the site is bound to the storage by name (`wrangler.toml`), and that name has to exist.

If you chose another name, also change `SITE` in `scripts/site/pages.ts` and the addresses in `index.html` and
`public/robots.txt`.

**So that it deploys by itself** on every change, add these in **Settings > Secrets and variables > Actions > Secrets**:

| Secret                  | What it is                                                                                                                                                                        |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CLOUDFLARE_ACCOUNT_ID` | On the Cloudflare dashboard, under **Workers & Pages**                                                                                                                            |
| `CLOUDFLARE_API_TOKEN`  | **My profile > API tokens > Create token > Custom token**, with two permissions: _Account, Cloudflare Pages, Edit_ and _Account, Workers Scripts, Edit_. Limit it to your account |

Without them the workflow checks the site, publishes the data, and says calmly that it did not deploy. If your project is not
called `gottagonyc`, add the variable `CLOUDFLARE_PROJECT`.

## 4. The daily digest

Collects what people sent from the app into one issue.

1. Make a long random secret:

   ```sh
   node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
   ```

2. Give the same value to both sides:

   ```sh
   npx wrangler@4 pages secret put DIGEST_TOKEN --project-name gottagonyc
   gh secret set DIGEST_TOKEN
   ```

3. Deploy the site once more, so it sees the secret.

It needs at least 24 characters. Without it the endpoint stays closed.

## 5. Settings for the repo

- **Settings > Actions > General > Workflow permissions**: keep "Read repository contents", and tick "Allow GitHub Actions to
  create and approve pull requests". The label `approved` needs it.
- `node scripts/repo/labels.ts owner/repo` creates the labels that the forms and the scripts use.
- **Settings > Code security**: turn on private vulnerability reporting and Dependabot alerts.

## What it costs

Nothing, on purpose.

- Pages and files are served without a limit on requests.
- Only `/api/*` runs code (`public/_routes.json`), and the free plan allows 100,000 of those a day for the whole account. The app
  asks once when it opens. Answers are kept for a minute, and bad requests are turned away before they reach the storage.
- The storage is one small object. It keeps two days of reports and cleans up after itself.
- When a limit is reached, `/api/` fails, the app says nothing, and everything else works as before.

## Look at it before it is live

`npm run preview` serves `dist/` with the same headers, addresses and 404 page as the real host, and with a reports API that
forgets everything when you stop it. `npx wrangler@4 pages dev` runs the real thing locally if you want to be sure.
