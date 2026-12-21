# PeerTube fork (amalg/PeerTube) - project notes

General project instructions are in `AGENTS.md`. This file records knowledge specific to this fork and to
peertube.dngr.us.

## Fork and deployment

- `develop` here is Amal's fork: upstream v9.0.0 plus fork commits (search method setting, extended search for playlists,
  player loop controls, followers page, search page playlist rows, Docker changes, channel ranking). Remotes: `origin` =
  github.com/amalg/PeerTube, `upstream` = Chocobozzz/PeerTube. Migration level 1210 (as v9.0.0).
- Upstream releases are merged as tags (`git merge v9.0.0`), not rebased. The v9.0.0 merge (2026-12-11, branch
  `upgrade/v9.0.0`) had 16 conflicts; its commit message says how each was resolved.
  - `config/config-schema.json` is generated from `config/default.yaml`, and CI's lint suite fails when it is stale. After
    changing `default.yaml`, run `npm run generate-config-schema`; without the project's dependencies installed, a copy of
    `scripts/generate-config-schema.ts` runs with only `js-yaml` and `tsx` installed next to it.
  - 9.0 declares configuration keys with `dynamicKey()` / `staticKey()` in `server/core/initializers/config.ts`.
- peertube.dngr.us is built from `origin/develop` on Beefcake: Docker Compose in `/home/amal/Docker/peertube`, service
  `peertube` built from `./src`, image `peertube-custom:latest`. The PFSENSE session operates Beefcake and deploys.
  Deploy: tag the running image for rollback (`peertube-custom:<name>`), `./backup.sh`, pull `./src`, `docker compose build
  peertube`, `docker compose up -d peertube`, then check that the web UI answers 200. Every deploy is a production change
  and needs Amal's approval. The image has no commit label, so `/api/v1/config` reports an empty `serverCommit`.
- 2026-11-13: deployed `565ed61c8` (channel ranking). Rollback image: `peertube-custom:8.2.2-pre-ranking`.
- 2026-12-11: deployed `a60eb5dc8` (upstream 9.0.0 merge, title-first hard split search), with PostgreSQL 13 upgraded to
  17.12 by dump and restore. Down about 4 minutes; startup takes about 3 minutes because the entrypoint's chown walks
  the NFS video mounts, while the migrations to 1210 took seconds. Rollback (image `peertube-custom:8.2.2-pre-9.0`, the
  PostgreSQL 13 data directory and a Redis snapshot) is kept until about 2026-12-25. The HA session ran it; its runbook
  is `docs/superpowers/plans/2026-12-11-peertube-9.0-upgrade.md` in the home-assistant repo.
- 2026-12-21: deployed `81b2cda3f` (the original publication date as the publication date), image
  `peertube-custom:9.0.0-81b2cda3f`. Rollback image: `peertube-custom:9.0.0-a60eb5dc8`. Back in about 90 seconds. GitHub
  Actions started no run for the pushes that day, so the tests ran in a throwaway Compose project on Beefcake: the new
  test file failed on the tests-only commit, then it and 24 affected files passed with the patch (`video-imports` and
  `video-channel-syncs` skip all their tests without HTTP imports). `up -d peertube` also recreated postgres and
  postfix: they read the same `.env`,
  edited after the 9.0 deploy (`PEERTUBE_TRUST_PROXY`), so their config hash had changed.

## Fork constraints

- Before 9.0, INCLUDE (covering) indexes crashed the startup model sync (sequelize 6.37.8 without
  `pnpm-patches/sequelize.patch`). 9.0 has the patch. The channel ranking still runs without its covering index, since
  upstream took migration number 1205.

## Channel ranking (recent views)

- API: sort `recentViews` / `-recentViews`, `recentViewsDays` (1-3650, default 365), `hasVideos=true`, plus `nsfw`,
  `nsfwFlagsIncluded`, `nsfwFlagsExcluded` (and `aiUsageOneOf` upstream) on `GET /api/v1/video-channels` and
  `GET /api/v1/search/video-channels`. Visibility = what the channel's own video list shows the same requester.
  A channel search sent to the search index answers 400 for the sort and `hasVideos`.
- Used by the DangerTube app's Platform tab (peertube-mobile repo, `docs/design/2026-11-12-channel-ranking.md`).
- Upstream: issue #7864 + PR #7866 (displayName sort 500 fix, branch `fix/channel-search-display-name-sort`); issue #7865
  (feature, cost question to maintainers). Feature branch `feat/channel-recent-views-sort` (on upstream develop, includes
  migration 1205: covering index `video_stat_video_id_start_date` INCLUDE ("views")). Amal chose to open the feature PR only
  after maintainers answer #7865.
- Measured (synthetic, PostgreSQL 14 defaults): with the covering index, 3M stat rows/year ~1.7 s (JIT off) / ~4 s (JIT
  on); 200k rows ~0.2 s; at peertube.dngr.us size (12,870 stat rows) 65-140 ms without the index. Cost is linear in the
  period's stat rows.
- Review of the fork on 9.0 (2026-12-11), left as is: a repeated `recentViewsDays` answers 500 (express-validator
  passes an array, and the SQL gets `make_interval(days => 5, 10)`); full-width `％`/`＿` may act as LIKE wildcards if
  `unaccent` folds them (upstream's search does the same); `hasVideos` and the ranking skip the plugin hooks of the
  channel video list; `GET /api/v1/video-channels` now answers 401 to an invalid token, as other endpoints with optional
  authentication do; the ranking sums every `videoStat` row of the period on each request.
- Follow-ups from the final review, for the feature PR: a search+ranking test that tells ranking from A-Z order; require
  `videoFilters` instead of the anonymous fallback; `.not().isArray()` on `recentViewsDays` (a repeated param gives 500);
  plugin hook params carry raw nsfw/aiUsage fields next to `videoFilters`; openapi sort enums list only some directions;
  replacement-prefix regex in the channel query builder would be sturdier as a builder option; migration 1205 rebuilds
  the index non-concurrently at startup (renumber if upstream takes 1205); untested rules (account muting, ascending
  recentViews, total without hasVideos, user NSFW policy without `nsfw`). Possibly the same displayName 500 on the
  playlist search (unverified).

## Search

- `search.search_method` (admin configuration, "Local search method"):
  - `default` is upstream's: since 9.0 a full text search over the name and the first 1000 characters of the description
    (`videoSearch` table), plus a trigram match of the name, an exact tag and the UUID. `-match` sorts by a score in
    steps of 0.1, then `publishedAt` descending.
  - `hard-split` (the fork's; peertube.dngr.us uses it) keeps a video when each word of the search appears, as a
    substring, in its name or anywhere in its description, or when the search is an exact tag or the UUID. `-match`
    lists the videos with every word in the name first, then the others, each group newest first (`publishedAt`). It
    uses at most 10 different words (`buildHardSplitTerms` in `server/core/models/shared/query.ts`), because each word
    adds LIKE conditions on the name and the whole description, which no index serves: every hard split search reads
    all descriptions, once per word.
- `search.extended_search.enabled` applies to playlist searches only (playlist descriptions); video searches include
  descriptions in both methods.
- Since 9.0 (upstream 4325c9fd8), channel searches, and playlist searches with the default method, of fewer than 3
  characters match only the beginning of a word of the name (trigram match), not its middle. On peertube.dngr.us on
  2026-12-11: "mu" finds Music and "mi" Professor Julius Sumner Miller and Dr. Michael Levin, but "us", "si" and "ic"
  find nothing. From 3 characters any part of a name matches. Hard split video and playlist searches still match parts
  of words of any length.
- The DangerTube app's "Search on <platform>" sends `sort=-match`, so it gets the hard-split order.

## Publication date (original date first)

- A video's publication date is `originallyPublishedAt` when set, else `publishedAt` (`getVideoPublicationDate` in
  `server/core/helpers/video.ts`). peertube.dngr.us mirrors YouTube videos and sets `originallyPublishedAt` to YouTube's
  publish time, so channel pages, search and subscriptions show and sort by that date, not the mirror date.
- Used by: `publishedAt` in the API formatter; every `publishedAt` sort of `VideosIdListQueryBuilder` (mapped to the
  existing `originallyPublishedAt` sort and its `video_published_at_for_order` index, so the default video sort, channel,
  account and subscription lists, feeds, overviews and recommendations); the tie order of `-match`; the `startDate` /
  `endDate` search filters; the sitemap's `publication_date`; the watch page's JSON-LD.
- Unchanged: the stored `publishedAt` (PeerTube resets it to now when a private video becomes public, which is why the
  date is computed rather than stored), ActivityPub, the trending/hot/best scores, the redundancy strategy.
- Upstream tests changed to the fork behaviour: `search-videos` (start date, advanced search order), `user-import`,
  and the shared helpers `completeVideoCheck` (`shared/videos.ts`) and `prepareImportExportTests` (`shared/import-export.ts`).
  The fork's own tests: `packages/tests/src/api/videos/original-publish-date.ts`.
- The `peertube-plugin-sort-originally-published-at` plugin on peertube.dngr.us did part of this for some lists; it is
  redundant with this change.

## Testing

- This Windows PC can't run Docker (see memory). Server tests ran in a throwaway Compose project on Beefcake operated by
  the PFSENSE session (postgres:14 + redis:7 + node:22.22.3 dev container, no project network because Beefcake has no free
  address pools). Removed after use.
- The checkout uses `core.autocrlf=true`: files on disk are CRLF, so shell scripts copied to Linux must be normalized. A
  snapshot of the working tree for a Linux box: temporary `GIT_INDEX_FILE` + `git add -A` + `commit-tree` + `git bundle`.
- Test upload helper (`server.videos.upload`) defaults to `nsfw: true`; pass `nsfw: false` when a test filters NSFW.
- Without whisper installed, `check-params/video-transcription` "Should fail to run transcription twice" (409 vs 204)
  and `notifications/caption-notifications` "transcription is enabled" fail; that's the environment, not the code.
- GitHub Actions runs upstream's Test workflow (17 suites, including `lint` and `client`) on every push of any branch to
  `origin`, so pushing a branch tests it without a Linux box; `gh run list -R amalg/PeerTube --branch <branch>`. The search
  tests are in the `api-check-params-search` suite. Pushing `develop` also starts CodeQL and Stats; Docker runs only on
  `master`.
