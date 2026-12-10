// Optional static compatibility check. SDK source is read as text, never executed.
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {existsSync, readFileSync} = require("node:fs");
const {homedir} = require("node:os");
const vm = require("node:vm");
const capture = require("../plugin/capture");

const directories = {
    bundled: "/Applications/ONLYOFFICE.app/Contents/Resources/editors/sdkjs/cell",
    updated: homedir() + "/Library/Application Support/asc.onlyoffice.ONLYOFFICE/data/addon/sdkjs/cell"
};
for (const [label, dir] of Object.entries(directories)) {
    const path = dir + "/sdk-all.js";
    test("matches renderer in the " + label + " desktop SDK", {skip: !existsSync(path)}, () => {
        const code = [path, dir + "/sdk-all-min.js"].map(p => readFileSync(p, "utf8")).join("\n");
        const alias = code.match(/\.asc_getActiveCellCoord\s*=\s*[\w$]+\.([\w$]+)/)[1];
        const start = code.indexOf(".prototype." + alias + "=function(");
        assert.notEqual(start, -1);
        const getter = code.slice(start, code.indexOf("};", start) + 1);
        const [, bookKey, sheetKey] = getter.match(/this\.([\w$]+)\.([\w$]+)\(\)/);
        const sources = [...code.matchAll(/function\([\w$]+,[\w$]+\)\{var\s+[\w$]+=[\w$]+\.([\w$]+)\([\w$]+\);[^{}]{0,150}AscCommonExcel\.getContext\([^{}]{0,650}\}/g)];
        assert.ok(sources.length > 0);
        const sheet = {};
        const proto = {};
        for (const [i, [src, measure]] of sources.entries()) {
            // Production code uses Function#toString. Substitute just the source
            // string and make any accidental invocation fail this test.
            const fn = function(a, b) { throw Error("must only measure"); };
            fn.toString = () => src;
            proto["method" + i] = fn;
            sheet[measure] = () => ({width: 17000, height: 100});
        }
        const book = Object.create(proto);
        book[sheetKey] = () => sheet;
        const editor = {
            [bookKey]: book, asc_getActiveCellCoord: getter,
            asc_getCellInfo: () => ({asc_getSelectionType: () => 1})
        };
        const r = {GetAreas: () => ({GetCount: () => 1}), GetRowsCount: () => 1,
            GetColumnsCount: () => 1, GetCol: () => 1, GetRow: () => 1};
        const env = {Api: {GetSelection: () => r}, Asc: {editor, Range: class {},
            c_oAscSelectionType: {RangeCells: 1}}};
        const reply = vm.runInNewContext("(" + capture + ")()", env);
        assert.equal(JSON.parse(reply).error, "large", "expected to reach the native size check");
    });
}
