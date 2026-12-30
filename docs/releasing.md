# Releasing

To release a version:

1. Change `version` in `package.json`, and run `npm install` so `package-lock.json` matches.
2. Add a `## <version>` section to `CHANGELOG.md` that says what's new. The tests fail without it.
3. Merge to `main`.

[CI](../.github/workflows/ci.yml) does the rest. It runs the tests, opens the preview in real VS Code, and only then publishes to the [Marketplace](https://marketplace.visualstudio.com/items?itemName=arronei.bikeshed-extension) and makes a [GitHub Release](https://github.com/arronei/bikeshed-extension/releases) with the `.vsix`. VS Code updates everyone who installed from the Marketplace.

A merge that doesn't change `version` releases nothing. If publishing fails, no GitHub Release is made: fix the cause, then use **Actions → CI → Run workflow**.

## One-time setup

CI signs in to the Marketplace with [Trusted Publishing](https://code.visualstudio.com/api/working-with-extensions/publishing-extension), so there is no token to store or renew. On the [publisher page](https://marketplace.visualstudio.com/manage/publishers/arronei), open **Trusted Publishing**, expand **Create** and enter:

| Field | Value |
|---|---|
| Policy name | `bikeshed-extension` |
| Repository owner | `arronei` |
| Repository name | `bikeshed-extension` |
| Workflow filename | `ci.yml` |
| Environment | leave empty |

## The site

[Pages](../.github/workflows/pages.yml) publishes `site/` to <https://arronei.github.io/bikeshed-extension/> on every change to it. One-time setup: in the repository's [Pages settings](https://github.com/arronei/bikeshed-extension/settings/pages), set **Source** to **GitHub Actions**.

## If you installed a `.vsix`

VS Code may not update an extension that was installed from a file. Uninstall it, then install **Bikeshed Preview** from the Marketplace.
