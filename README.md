# Copy as Picture for ONLYOFFICE

Copy a spreadsheet range to the clipboard as an image, or save it as a PNG. The editor renders the entire selection, including cells outside the visible window.

[Download the plugin](dist/onlyoffice-copy-as-picture.plugin?raw=true) · [Sample workbook](tests/fixture.xlsx?raw=true) · [API and rendering notes](docs/research.md)

## Features

- Preserve formatted values, fonts, fills, borders, alignment, merged cells and cell dimensions.
- Check the range address and image dimensions. Inspect the whole selection or zoom to actual pixels.
- Render offline in memory using the bundled editor SDK, without screen capture permissions or a background service.

## Installation

### Offline installation with Plugin Manager

1. Download the `.plugin` file linked above and open an editable spreadsheet in ONLYOFFICE Desktop Editors.
2. Go to **Plugins → Plugin Manager**. At the bottom of the left panel, choose **Install plugin manually** and open the downloaded file.
3. Reopen the workbook if **Copy as Picture** does not immediately appear on the **Plugins** tab.

To uninstall, open **Plugins → Plugin Manager → Installed** and choose **Remove** under **Copy as Picture**. [ONLYOFFICE installation guide](https://api.onlyoffice.com/docs/plugins/development-workflow/installing-and-testing/desktop-editors-installation)

### Manual installation on macOS

The desktop test used this installation method. Quit the editor and run these commands from the repository root. Extraction requires a new plugin folder.

```sh
plugins_dir="$HOME/Library/Application Support/asc.onlyoffice.ONLYOFFICE/data/sdkjs-plugins"
plugin_dir="$plugins_dir/{2F891DD6-FAB8-4041-85B1-FA4D5852F784}"
mkdir -p "$plugins_dir"
mkdir "$plugin_dir" && unzip dist/onlyoffice-copy-as-picture.plugin -d "$plugin_dir"
```

Restart the editor. To uninstall, quit the editor and move the folder named `{2F891DD6-FAB8-4041-85B1-FA4D5852F784}` out of `sdkjs-plugins`.

## Usage

1. Select a rectangle of cells. To try the sample workbook, enter `B2:E105` in the name box beside the formula bar and press Enter.
2. Right-click the selection and choose **Copy as Picture**, or choose **Plugins → Copy as Picture**. The preview opens and attempts to copy the image. When **Image copied.** appears, paste into the destination application.
3. Choose **Actual pixels** to scroll through details and **Fit to window** to see the full range again. These controls change only the preview.
4. Use **Copy image** to copy again or retry with the editor in the foreground. If rendering and decoding take 30 seconds or longer, the plugin skips automatic copying. Keep the preview open and click **Copy image** when the image appears. **Save PNG** downloads the same image at its original dimensions.

## How It Works

Both commands check the editor and document copy permissions before reading the selection. If the plugin cannot identify either permission check, it stops before rendering. The plugin then validates the range and measures it in physical pixels. The internal sdkjs `printForOleObject` method draws the range on an offscreen canvas. The plugin fills the background white and encodes the canvas as PNG. The preview checks the decoded dimensions and uses the same bytes for copy and download.

The public spreadsheet API has no direct range-to-PNG export. For SDK builds with renamed methods, the plugin matches the native renderer's function structure. If it cannot identify a unique match, it reports an incompatible renderer. [API research and measurements](docs/research.md)

## Compatibility & Limitations

| Area | Scope |
| --- | --- |
| Desktop testing | Both commands were tested in ONLYOFFICE Desktop Editors 10.0.0.169 on macOS 27.2.1 (Retina, local XLSX, 100% sheet zoom, Chinese-language editor). The plugin UI is in English. Other desktop releases, Windows, Linux, the web editor and the English-language host UI remain untested. |
| Selection | One contiguous rectangle in an editable spreadsheet that allows copying. Multiple areas, whole rows or columns, drawing objects and fully hidden ranges are unsupported. |
| Size limits | Up to 250,000 cells, 20,000 rows and 16,383 columns. At most 16,384 pixels per side and 32,000,000 pixels total. Oversized selections produce an error. |
| Rendering | Resolution depends on sheet zoom and display density. The native renderer can add edge padding, draw hidden gridlines and substitute missing fonts. Complex conditional formatting, floating shapes, merges that cross the selection boundary and unusual zoom levels are unverified. |
| Clipboard | The plugin writes `image/png`. The tested Mac returned `public.tiff` with identical decoded RGBA values and a different ICC profile. Paste results can vary with the receiving application's color management. Use **Save PNG** for the original file. |

## Development

Requires Node.js 20+, npm and Python 3.9+. The project has no npm dependencies.

```sh
npm test        # Run the capture, integration and SDK checks
npm run build   # Rebuild dist/onlyoffice-copy-as-picture.plugin
npm run verify  # Run tests and compare the packaged files with their sources
```

To build with Python alone, run `python3 scripts/package.py`. The archive contains eight runtime files and the MIT `LICENSE` at the root. Git checks out these files with LF line endings, and the build uses fixed timestamps.

In a Git checkout, run `python3 scripts/check_english.py` to scan tracked text and the contents of the plugin and sample workbook for characters in U+4E00–U+9FFF.

| Path | Contents |
| --- | --- |
| [plugin/](plugin/) | `main.js` registers commands and manages the preview window. `capture.js` validates and renders the selection. `preview.js` handles display, copy and download. |
| [scripts/package.py](scripts/package.py) | Builds the archive and verifies its integrity, file list and contents. |
| [tests/](tests/) | Tests, sample workbook and macOS clipboard helper. Two optional checks verify permission and renderer detection against the bundled and updated SDK source if installed. |

### Check a capture on macOS

In the sample workbook, capture `B2:E105` from each command. Check the merged title, header, alternating fills and double bottom border. The last row should show **Batch 100**, **12,444.67**, **100.0%** and **2026-04-10**. The recorded Retina capture measured **1187 × 3881 pixels**.

Choose **Save PNG**, then **Copy image**. With Xcode Command Line Tools installed, compare the clipboard image with the saved file. The helper checks dimensions and RGBA values, ignoring ICC profiles.

```sh
swift tests/check-clipboard.swift ~/Downloads/Selection-B2-E105.png
```

## License

[MIT](LICENSE)
