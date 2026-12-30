# Bikeshed Preview

Edit [Bikeshed](https://speced.github.io/bikeshed/) specs (`.bs` files) in VS Code with a live preview to the side, like the built-in Markdown preview.

![A .bs file open in VS Code, with the built spec beside it.](images/preview.png)

## Features

- **Preview to the side**: the preview button in the editor title bar, or `Ctrl+K V`. `Ctrl+Shift+V` opens it in the same column. (`Cmd` on macOS.)
- **Live updates**: the preview is built from what you've typed, saved or not. It's Bikeshed's own output, so it looks like the published spec.
- **Scroll sync** both ways, and double-click in the preview to jump to the source.
- **Bikeshed's errors and warnings** in the Problems panel, on the right line, including in included files. They show while the preview is open.
- **Syntax highlighting** for metadata, headings and Bikeshed's autolinks, such as `[=term=]`, `{{Interface}}` and `<<type>>`.

There is one preview, and it follows the `.bs` file you're editing.

## Install

Search for **Bikeshed Preview** in VS Code's Extensions view, or run `code --install-extension arronei.bikeshed-extension`. It's on the [Marketplace](https://marketplace.visualstudio.com/items?itemName=arronei.bikeshed-extension), and VS Code keeps it up to date. Each version's `.vsix` is also on its [GitHub release](https://github.com/arronei/bikeshed-extension/releases). What's new: [CHANGELOG.md](CHANGELOG.md)

## Requirements

The preview runs Bikeshed on your computer, which needs [Python](https://www.python.org/downloads/). If Bikeshed isn't there, the preview offers to install it, or you can [install it yourself](https://speced.github.io/bikeshed/#installing).

The stylesheets of W3C, CSSWG and WHATWG specs come from the web, so the preview looks plain when you're offline.

## Commands

| Command | What it does |
|---|---|
| Bikeshed: Open Preview to the Side | Opens the preview next to the editor |
| Bikeshed: Open Preview | Opens the preview in the editor's column |
| Bikeshed: Refresh Preview | Builds the preview again |
| Bikeshed: Show Source | Goes from the preview to its `.bs` file |
| Bikeshed: Update Spec Data | Runs `bikeshed update`, for the latest cross-references. The preview never updates them by itself. |

## Settings

| Setting | Default | Description |
|---|---|---|
| `bikeshed.path` | | Full path to `bikeshed`. When empty, the extension looks on your `PATH`, then tries Python. |
| `bikeshed.preview.updateOn` | `type` | Update as you `type`, or on `save` |
| `bikeshed.preview.scrollPreviewWithEditor` | `true` | Scroll the preview when the editor scrolls |
| `bikeshed.preview.scrollEditorWithPreview` | `true` | Scroll the editor when the preview scrolls |
| `bikeshed.preview.doubleClickToSwitchToEditor` | `true` | Double-click in the preview to go to the source |
| `bikeshed.allowNonlocalFiles` | `false` | Let specs include files from folders above their own |

## Good to know

- Bikeshed's output has no source line numbers. Scroll sync lines up headings, ids and definitions, and estimates in between.
- When a spec with unsaved changes uses local files (includes, images), a hidden copy named `.<name>.<random>.bikeshed-preview.bs` sits next to it while it builds, because Bikeshed finds those files relative to the spec. It's deleted right after.
- The preview only runs in [trusted workspaces](https://code.visualstudio.com/docs/editor/workspace-trust). Scripts inside a spec run in the preview. Scripts from the web don't load, except the ones from `www.w3.org` and `resources.whatwg.org` that published specs use.

## Development

There is no build step. Open the folder in VS Code and press `F5` to try the extension on `test/fixture`.

```powershell
npm test               # Set BIKESHED_PATH if Bikeshed isn't on your PATH
npm install            # Once, before test:vscode
npm run test:vscode    # Opens the preview in a separate copy of VS Code
npm run package        # Makes the .vsix file
```

Publishing a new version: [docs/releasing.md](docs/releasing.md)

## Support

If this extension helps you, you can [buy me a coffee](https://buymeacoffee.com/arronei).

## License

[CC0 1.0](LICENSE), the same as Bikeshed.
