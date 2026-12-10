# Rendering a spreadsheet selection as PNG

## API investigation

On December 6, 2026, we evaluated how to capture a cell range extending beyond the visible worksheet. The spreadsheet plugin API provides `GetImageDataFromSelection` for selected drawing objects. The public `ApiRange` interface exposes cell ranges, displayed text and dimensions, but lacks a direct PNG export for cells. [Spreadsheet plugin API](https://api.onlyoffice.com/docs/plugins/interacting-with-editors/spreadsheet-api/) · [ApiRange](https://api.onlyoffice.com/docs/office-api/usage-api/spreadsheet-api/ApiRange)

In sdkjs, `Clipboard.drawSelectedArea` accumulates row heights and column widths. When it reaches a size limit, it can copy only the upper-left portion of a selection. One way to avoid truncation is to check the full dimensions first, then call the underlying `WorkbookView.printForCopyPaste` renderer directly. It calls `WorksheetView.drawForPrint` to draw the entire range offscreen, including cells outside the viewport. [Clipboard.drawSelectedArea](https://github.com/ONLYOFFICE/sdkjs/blob/master/cell/model/clipboard.js) · [WorkbookView.printForCopyPaste](https://github.com/ONLYOFFICE/sdkjs/blob/master/cell/view/WorkbookView.js) · [WorksheetView.drawForPrint](https://github.com/ONLYOFFICE/sdkjs/blob/master/cell/view/WorksheetView.js)

## Renderer comparison

We selected `B2:E105` in the original [test workbook](../tests/fixture.xlsx) on a Retina display at 100% worksheet zoom. These measurements apply to ONLYOFFICE Desktop Editors 10.0.0.169 on macOS. The second trial temporarily increased worksheet zoom.

| Rendering method | Output (pixels) | Observation |
| --- | --- | --- |
| `printForCopyPaste` | 593 × 1940 | Captured the entire range at logical resolution, losing the Retina scale factor. |
| `printForCopyPaste` at increased zoom | 1185 × 3879 | Produced uneven letter spacing. We ruled out this approach. |
| [`printForOleObject`](https://github.com/ONLYOFFICE/sdkjs/blob/master/cell/view/WorkbookView.js) | 1187 × 3881 | Preserved physical resolution and normal letter spacing. The last row was visible. |

The plugin uses the third method. It first calls `getPrintOleRangePosition` to measure the range in physical pixels, including edge padding. The SDK then renders the entire range onto an offscreen canvas. This uses the OLE image-generation routine without inserting an object into the worksheet. The plugin fills the canvas with white behind the rendered pixels and encodes the result as PNG. The renderer can draw default gridlines even when they are hidden in the worksheet.

## SDK integration

The macro environment isolates editor commands from the DOM. On desktop, `callCommand` declares a local `Asc` containing only `scope`, which hides the SDK renderer. The plugin uses the same SDK's `executeCommand` with recalculation disabled. It sends a fixed capture function whose source is independent of worksheet data and user-supplied scripts. The preview page handles display, clipboard writes and export. [Macro environment](https://github.com/ONLYOFFICE/sdkjs/blob/master/common/macros.js)

Both the SDK bundled with macOS Desktop Editors 10.0.0 and the SDK in its per-user update directory contained the drawing routines. Their minified names differed. These are internal methods and may change with an upgrade. The plugin looks for the named methods first. For minified builds, it requires a unique match for the verified function structure before calling the renderer. An ambiguous or missing match yields a compatibility error.

## Menus, preview and clipboard

- A system plugin can start with the document. It can add a button to the `plugins` toolbar tab and must answer every context-menu display event, including those with no applicable items. The preview uses `PluginWindow`. [System plugins](https://api.onlyoffice.com/docs/plugins/configuration/types) · [Toolbar](https://api.onlyoffice.com/docs/plugins/customization/toolbar) · [Context menu](https://api.onlyoffice.com/docs/plugins/customization/context-menu) · [Plugin windows](https://api.onlyoffice.com/docs/plugins/customization/windows-and-panels)
- Desktop Editors required the child window to declare both `EditorsSupport` and `isVisual`. An empty `items` array on the toolbar button still created a dropdown. Omitting the field produced a single-click button. The manifest declares both `onToolbarMenuClick` and `onContextMenuClick`.
- Giving the preview button DOM focus with `focus()` could still leave clipboard writes blocked. Activating the embedded page with `PluginWindow.activate(true)` before sending the image allowed automatic copying from both the toolbar and the context menu.
- On macOS, we read the image back through `NSPasteboard` and compared the decoded RGBA values. The clipboard TIFF and the exported PNG for the sample selection had identical pixel values but different ICC profiles. The installable package excludes both the [comparison tool](../tests/check-clipboard.swift) and the test workbook.
