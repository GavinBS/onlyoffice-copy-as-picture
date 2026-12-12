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

function methodSource(code, name) {
    const prefix = ".prototype." + name + "=";
    const start = code.indexOf(prefix + "function(");
    assert.notEqual(start, -1, "Missing SDK method " + name);
    const source = code.slice(start + prefix.length).match(/^function\(.*?\}(?=;\s*[\w$]+\.prototype\.)/s);
    assert.ok(source, "Cannot extract SDK method " + name);
    return source[0];
}

function stub(source) {
    const fn = function(a, b) { throw Error("Unexpected SDK call"); };
    fn.toString = () => source;
    return fn;
}

for (const [label, dir] of Object.entries(directories)) {
    const paths = [dir + "/sdk-all.js", dir + "/sdk-all-min.js"];
    test("checks copy permissions and renderer in the " + label + " desktop SDK", {skip: !paths.every(existsSync)}, () => {
        const code = paths.map(p => readFileSync(p, "utf8")).join("\n");
        const alias = code.match(/\.asc_getActiveCellCoord\s*=\s*[\w$]+\.([\w$]+)/)[1];
        const getter = methodSource(code, alias);
        const [, bookKey, sheetKey] = getter.match(/this\.([\w$]+)\.([\w$]+)\(\)/);
        const docAlias = code.match(/\.asc_setDocInfo\s*=\s*[\w$]+\.([\w$]+)/)[1];
        const setDocInfo = methodSource(code, docAlias);
        const setProperties = methodSource(code, "pluginMethod_SetProperties");
        // Infer the keys from field reads, independently of the plugin's assignment patterns.
        const [, docKey] = setDocInfo.match(/var\s+[\w$]+\s*=\s*this\.([\w$]+)/);
        const [, copyKey] = setProperties.match(/["']copyoutenabled["'][^;]*;\s*this\.[\w$]+\(this\.([\w$]+)\)/);
        const sources = [...code.matchAll(/function\([\w$]+,[\w$]+\)\{var\s+[\w$]+=[\w$]+\.([\w$]+)\([\w$]+\);[^{}]{0,150}AscCommonExcel\.getContext\([^{}]{0,650}\}/g)];
        assert.ok(sources.length > 0);
        const sheet = {};
        const proto = {};
        let measurements = 0;
        for (const [i, [src, measure]] of sources.entries()) {
            proto["method" + i] = stub(src);
            sheet[measure] = () => {
                measurements++;
                return {width: 17000, height: 100};
            };
        }
        const book = Object.create(proto);
        book[sheetKey] = () => sheet;
        const permissions = {copy: true};
        const editor = {
            [bookKey]: book, asc_getActiveCellCoord: stub(getter),
            [docKey]: {asc_getPermissions: () => permissions}, asc_setDocInfo: stub(setDocInfo),
            [copyKey]: true, pluginMethod_SetProperties: stub(setProperties),
            asc_getCellInfo: () => ({asc_getSelectionType: () => 1})
        };
        const r = {GetAreas: () => ({GetCount: () => 1}), GetRowsCount: () => 1,
            GetColumnsCount: () => 1, GetCol: () => 1, GetRow: () => 1};
        const env = {Api: {GetSelection: () => r}, Asc: {editor, Range: class {},
            c_oAscSelectionType: {RangeCells: 1}}};
        const run = () => JSON.parse(vm.runInNewContext("(" + capture + ")()", env)).error;
        editor[copyKey] = false;
        assert.equal(run(), "denied", "copyoutenabled is false");
        editor[copyKey] = true;
        permissions.copy = false;
        assert.equal(run(), "denied", "document disallows copying");
        assert.equal(measurements, 0, "permission checks must precede measurement");
        permissions.copy = true;
        assert.equal(run(), "large", "expected to reach the native size check");
        assert.equal(measurements, 1);
    });
}
