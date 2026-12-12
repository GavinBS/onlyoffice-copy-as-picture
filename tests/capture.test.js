const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const capture = require("../plugin/capture");

function fixture() {
    const selection = {
        GetAreas: () => ({GetCount: () => 1}),
        GetRow: () => 4, GetCol: () => 3, GetRowsCount: () => 101,
        GetColumnsCount: () => 2, GetAddress: () => "C4:D104"
    };
    const canvas = {
        width: 303, height: 4403,
        getContext: () => ({save() {}, fillRect() {}, restore() {}}),
        toDataURL: () => "data:image/png;base64,iVBORw0KGgo="
    };
    const sheet = {getPrintOleRangePosition: () => ({width: 303, height: 4403})};
    const calls = [];
    const wb = {
        getWorksheet: () => sheet,
        printForOleObject(ws, range) { calls.push(range.args); return {canvas}; }
    };
    const editor = {
        wb, asc_getCellInfo: () => ({asc_getSelectionType: () => 1}),
        isCopyOutEnabled: () => true,
        DocInfo: {asc_getPermissions: () => ({copy: true})}
    };
    const env = {
        Api: {GetSelection: () => selection},
        Asc: {editor, c_oAscSelectionType: {RangeCells: 1}, Range: class {
            constructor(...args) {this.args = args;}
        }}
    };
    // Mirror string transport. No Node globals or closures in the editor.
    const run = () => JSON.parse(vm.runInNewContext("(" + capture + ")()", env));
    return {selection, editor, sheet, calls, canvas, env, run};
}

test("prefers GetColumnsCount, passes the full zero-based range and reports physical pixels", () => {
    const f = fixture();
    f.selection.GetColsCount = () => assert.fail("unexpected fallback");
    const result = f.run();
    assert.equal(result.address, "C4:D104");
    assert.equal(result.height, 4403);
    assert.deepEqual(f.calls, [[2, 3, 3, 103]]);
});

test("falls back to GetColsCount when GetColumnsCount is missing", () => {
    const f = fixture();
    delete f.selection.GetColumnsCount;
    f.selection.GetColsCount = () => 3;
    f.run();
    assert.deepEqual(f.calls, [[2, 3, 4, 103]]);
});

test("rejects ambiguous, prohibited, invisible and oversized selections before drawing", () => {
    for (const [modify, reason] of [
        [f => f.selection.GetAreas = () => ({GetCount: () => 2}), "selection"],
        [f => f.editor.asc_getSelectedDrawingObjectsCount = () => 1, "selection"],
        [f => f.editor.isCopyOutEnabled = () => false, "denied"],
        [f => f.editor.DocInfo = {asc_getPermissions: () => ({copy: false})}, "denied"],
        [f => f.selection.GetRowsCount = () => 1048576, "large"],
        [f => f.sheet.getPrintOleRangePosition = () => ({width: 3, height: 50}), "hidden"],
        [f => f.sheet.getPrintOleRangePosition = () => ({width: 16385, height: 10}), "large"],
        [f => f.sheet.getPrintOleRangePosition = () => ({width: 6000, height: 6000}), "large"],
        [f => delete f.editor.wb, "unsupported"]
    ]) {
        const f = fixture();
        modify(f);
        assert.equal(f.run().error, reason);
        assert.equal(f.calls.length, 0);
    }
});

test("a readable document with no copy override uses the SDK default", () => {
    for (const permissions of [null, undefined, {}, {edit: true}]) {
        const f = fixture();
        f.editor.DocInfo.asc_getPermissions = () => permissions;
        assert.equal(f.run().address, "C4:D104");
    }
});

test("renamed permission fields are checked before accessing the selection", () => {
    const f = fixture();
    const editor = f.editor;
    delete editor.isCopyOutEnabled;
    delete editor.DocInfo;
    editor.pluginMethod_SetProperties = function (props) {
        for (const key in props) {
            switch (key) {
                case "copyoutenabled": this.flag = props[key]; break;
            }
        }
    };
    editor.asc_setDocInfo = function (doc) {
        doc && (this.doc = doc);
        this.doc && this.update();
    };
    editor.flag = true;
    editor.doc = {asc_getPermissions: () => ({copy: true})};
    assert.equal(f.run().address, "C4:D104");

    f.env.Api.GetSelection = () => assert.fail("unexpected selection access");
    editor.flag = false;
    assert.equal(f.run().error, "denied");
    editor.flag = true;
    editor.doc.asc_getPermissions = () => ({copy: false});
    assert.equal(f.run().error, "denied");
    assert.equal(f.calls.length, 1);
});

test("unrecognized or unreadable permission checks stop capture before selection access", () => {
    for (const change of [
        editor => { delete editor.isCopyOutEnabled; },
        editor => { delete editor.DocInfo; },
        editor => {
            delete editor.isCopyOutEnabled;
            editor.flag = false;
            editor.pluginMethod_SetProperties = function (props) { this.flag = props.copyoutenabled; };
        },
        editor => {
            delete editor.DocInfo;
            editor.doc = {asc_getPermissions: () => ({copy: false})};
            editor.asc_setDocInfo = function (doc) { if (doc) this.doc = doc; };
        },
        editor => { editor.DocInfo = {}; },
        editor => { editor.isCopyOutEnabled = () => undefined; },
        editor => { editor.DocInfo.asc_getPermissions = () => ({copy: "false"}); },
        editor => { editor.DocInfo.asc_getPermissions = () => { throw Error("unreadable"); }; }
    ]) {
        const f = fixture();
        change(f.editor);
        f.env.Api.GetSelection = () => assert.fail("unexpected selection access");
        assert.equal(f.run().error, "unsupported", String(change));
        assert.equal(f.calls.length, 0);
    }
});

test("invalid PNG and truncated canvas never become successful previews", () => {
    const f = fixture();
    f.canvas.toDataURL = () => "data:,";
    assert.equal(f.run().error, "render");
    f.canvas.width--;
    f.canvas.toDataURL = () => assert.fail("unexpected encoding");
    assert.equal(f.run().error, "render");
});

test("recognizes renamed SDK members without invoking unrelated methods or getters", () => {
    const f = fixture();
    delete f.editor.wb;
    const proto = {
        active() {return {measure: f.sheet.getPrintOleRangePosition, draw() {}};},
        get bogus() {throw Error("unsafe getter");},
        unrelated() {throw Error("unsafe call");},
        emit: function(s,r){var z=s.measure(r);r=this.page(z,r);z=AscCommonExcel.getContext(z.width,z.height,this);s.draw(z,r,0,1);return z},
        page() {}
    };
    f.editor.q = Object.create(proto);
    f.editor.asc_getActiveCellCoord = function(){var u=this.q.active();if(u)return u.coord()};
    global.AscCommonExcel = {getContext: () => ({canvas: f.canvas})};
    try {
        assert.equal(f.run().width, 303);
        proto.ambiguous = proto.emit;
        assert.equal(f.run().error, "unsupported");
    } finally {
        delete global.AscCommonExcel;
    }
});
