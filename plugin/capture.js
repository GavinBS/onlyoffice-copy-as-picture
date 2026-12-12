/* Runs in the spreadsheet SDK via executeCommand. Keep this function self-contained.
 * Never interpolate cell values, addresses or window messages into command source.
 */
function captureSelection() {
    "use strict";

    function fail(error) {
        return JSON.stringify({error: error});
    }

    // Closure Compiler renames internal members between desktop builds. Use the
    // public coordinate getter as an anchor, and match ONLY the two-argument
    // OLE renderer that allocates an unscaled canvas. Never trial-call methods.
    function getRenderer(editor) {
        if (editor.wb && typeof editor.wb.getWorksheet === "function" &&
            typeof editor.wb.printForOleObject === "function") {
            var ws = editor.wb.getWorksheet();
            return {book: editor.wb, sheet: ws, measure: ws.getPrintOleRangePosition,
                print: editor.wb.printForOleObject};
        }
        var anchor = String(editor.asc_getActiveCellCoord).replace(/\s/g, "")
            .match(/=this\.([\w$]+)\.([\w$]+)\(\);if\(/);
        if (!anchor) return null;
        var book = editor[anchor[1]];
        if (!book || typeof book[anchor[2]] !== "function") return null;
        var proto = Object.getPrototypeOf(book);
        var matches = [];
        Object.getOwnPropertyNames(proto).forEach(function (key) {
            var fn = Object.getOwnPropertyDescriptor(proto, key).value;
            if (typeof fn !== "function" || fn.length !== 2) return;
            var src = String(fn).replace(/\s/g, "");
            var signature = src.match(/^function\(([\w$]+),([\w$]+)\)\{var([\w$]+)=\1\.([\w$]+)\(\2\);/);
            if (!signature || !/AscCommonExcel\.getContext\(([\w$]+)\.width,\1\.height,this\)/.test(src) ||
                !/,[\w$]+,0,1\);return[\w$]+\}$/.test(src)) return;
            matches.push({print: fn, measure: signature[4]});
        });
        if (matches.length !== 1) return null;
        var sheet = book[anchor[2]]();
        return {book: book, sheet: sheet, measure: sheet[matches[0].measure], print: matches[0].print};
    }

    // Both the editor and the document must allow copying. Renamed fields
    // come from the SDK's setters. An unknown layout must stop the capture.
    function copyPermissionError(editor) {
        var enabled = typeof editor.isCopyOutEnabled === "function" ? editor.isCopyOutEnabled() : undefined;
        var key = String(editor.pluginMethod_SetProperties)
            .match(/case\s*["']copyoutenabled["']\s*:\s*this\.([\w$]+)\s*=(?!=)/);
        var flag = key && editor[key[1]];
        if (enabled === false || flag === false) return "denied";
        if (enabled === undefined) enabled = flag;

        var info = editor.DocInfo;
        if (!info && editor.asc_setDocInfo) {
            var field = String(editor.asc_setDocInfo).match(/this\.([\w$]+)\s*=\s*[\w$]+\s*;?\s*\)?\s*;?\s*this\.\1\s*&&/);
            if (field) info = editor[field[1]];
        }
        if (!info || typeof info.asc_getPermissions !== "function") return "unsupported";
        var permissions = info.asc_getPermissions();
        // Desktop initializes Permissions to null and can pass an omitted document
        // setting through as undefined. The SDK defaults to copy enabled in both cases.
        if (permissions != null) {
            if (typeof permissions !== "object" || Array.isArray(permissions)) return "unsupported";
            var copy = permissions.copy;
            if (copy === false) return "denied";
            if (copy !== undefined && copy !== true) return "unsupported";
        }
        return enabled === true ? null : "unsupported";
    }

    try {
        var editor = typeof Asc !== "undefined" && Asc.editor;
        if (!editor || typeof Asc.Range !== "function") return fail("unsupported");
        var permissionError = copyPermissionError(editor);
        if (permissionError) return fail(permissionError);
    } catch (err) {
        return fail("unsupported");
    }

    try {
        var selection = Api.GetSelection();
        if (!selection || selection.GetAreas().GetCount() !== 1) return fail("selection");
        var info = editor.asc_getCellInfo();
        if (!info || info.asc_getSelectionType() !== Asc.c_oAscSelectionType.RangeCells ||
            (editor.asc_getSelectedDrawingObjectsCount && editor.asc_getSelectedDrawingObjectsCount() > 0)) {
            return fail("selection");
        }
        var rows = selection.GetRowsCount();
        var cols = typeof selection.GetColumnsCount === "function" ? selection.GetColumnsCount() : selection.GetColsCount();
        if (rows * cols > 250000 || rows > 20000 || cols >= 16384) return fail("large");
        var x = selection.GetCol() - 1, y = selection.GetRow() - 1;
        var range = new Asc.Range(x, y, x + cols - 1, y + rows - 1);
        var renderer = getRenderer(editor);
        if (!renderer || typeof renderer.measure !== "function") return fail("unsupported");
        var size = renderer.measure.call(renderer.sheet, range);
        if (!size || !Number.isFinite(size.width) || !Number.isFinite(size.height)) return fail("unsupported");
        // The native OLE page adds three physical pixels to each axis.
        if (size.width <= 3 || size.height <= 3) return fail("hidden");
        if (size.width > 16384 || size.height > 16384 || size.width * size.height > 32000000) return fail("large");

        var ctx = renderer.print.call(renderer.book, renderer.sheet, range);
        var canvas = ctx && ctx.canvas;
        if (!canvas || canvas.width !== Math.floor(size.width) || canvas.height !== Math.floor(size.height)) {
            return fail("render");
        }
        var g = canvas.getContext("2d");
        g.save();
        g.globalCompositeOperation = "destination-over";
        g.fillStyle = "#fff";
        g.fillRect(0, 0, canvas.width, canvas.height);
        g.restore();
        var png = canvas.toDataURL("image/png");
        if (png.indexOf("data:image/png;base64,iVBOR") !== 0) return fail("render");
        return JSON.stringify({address: selection.GetAddress(), width: canvas.width, height: canvas.height, png: png});
    } catch (err) {
        return fail("render");
    }
}

if (typeof module !== "undefined") module.exports = captureSelection;
