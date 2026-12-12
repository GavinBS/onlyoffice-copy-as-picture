const {test} = require("node:test");
const assert = require("node:assert/strict");
const {resolveObjectURL} = require("node:buffer");
const {readFileSync} = require("node:fs");
const vm = require("node:vm");
const {setImmediate: flushWrites} = require("node:timers/promises");
const manifest = require("../plugin/config.json");

function run(file, env) {
    const filename = require.resolve("../plugin/" + file);
    vm.runInNewContext(readFileSync(filename, "utf8"), env, {filename});
}

function background(info = {}) {
    const methods = {}, clicks = {}, windows = [];
    const plugin = {
        info, guid: manifest.guid,
        attachToolbarMenuClickEvent(id, cb) { clicks.toolbar = {id, cb}; },
        attachContextMenuClickEvent(id, cb) { clicks.context = {id, cb}; },
        attachEditorEvent(id, cb) { clicks[id] = cb; },
        executeMethod(id, [args]) { methods[id] = args; },
        executeCommand(type, src, cb) {
            assert.equal(type, "command");
            assert.equal(this.info.recalculate, false);
            assert.match(src, /^\(function captureSelection\(/);
            this.finish = cb;
        }
    };
    class PluginWindow {
        constructor() { windows.push(this); this.id = windows.length; }
        show(config) { this.config = config; }
        attachEvent(name, cb) { this[name] = cb; }
        command(name, payload) { assert.equal(this.focused, true); this[name] = payload; }
        activate(focus) { this.focused = focus; }
        close() { this.closed = true; }
    }
    const Asc = {plugin, PluginWindow};
    const env = {Asc, window: {Asc}, URL, location: {href: "file:///plugin/index.html?lang=en"}};
    run("capture.js", env);
    run("main.js", env);
    plugin.init();
    return {plugin, methods, clicks, windows};
}

test("desktop manifest subscribes to both clicks and creates a button without a dropdown", () => {
    const variation = manifest.variations[0];
    assert.deepEqual(variation.EditorsSupport, ["cell"]);
    assert.equal(variation.type, "system");
    assert.ok(variation.events.includes("onToolbarMenuClick"));
    assert.ok(variation.events.includes("onContextMenuClick"));
    const {methods, clicks} = background();
    const [tab] = methods.AddToolbarMenuItem.tabs;
    const [button] = tab.items;
    assert.equal(tab.id, "plugins");
    assert.equal(button.text, "Copy as Picture");
    assert.equal(button.id, clicks.toolbar.id);
    assert.equal(button.items, undefined);
    for (const type of ["Selection", "Target", "Cell"]) {
        clicks.onContextMenuShow({type});
        const [item] = methods.AddContextMenuItem.items;
        assert.equal(item.id, clicks.context.id);
        assert.equal(item.text, "Copy as Picture");
    }
    clicks.onContextMenuShow({type: "Image"});
    assert.equal(methods.AddContextMenuItem.items.length, 0);
});

test("view mode registers neither entry point", () => {
    const {methods, clicks} = background({isViewMode: true});
    assert.deepEqual(methods, {});
    assert.deepEqual(clicks, {});
});

test("one dialog at a time, stale replies are dropped, focus precedes delivery", () => {
    const {plugin, clicks, windows} = background();
    clicks.context.cb();
    clicks.toolbar.cb();
    assert.equal(windows.length, 1);
    const first = windows[0];
    assert.equal(first.focused, true);
    assert.equal(first.config.description, "Copy as Picture");
    assert.equal(first.config.EditorsSupport[0], "cell");
    assert.equal(first.config.url, "file:///plugin/preview.html");
    first.ready();
    const stale = plugin.finish;
    plugin.button(-1, first.id);
    assert.equal(first.closed, true);
    clicks.toolbar.cb();
    const next = windows[1];
    next.ready();
    const current = plugin.finish;
    first.ready();
    assert.equal(plugin.finish, current);
    stale('{"address":"stale"}');
    assert.equal(first.picture, undefined);
    assert.equal(next.picture, undefined);
    plugin.finish(undefined);
    assert.equal(next.picture.error, "unsupported");
});

function preview(write, overrides = {}) {
    const elements = {};
    const getElementById = id => elements[id] ??= {hidden: true, focus() {}, decode: async () => {},
        naturalWidth: 2, naturalHeight: 1};
    const plugin = {
        attachEvent(name, cb) {this[name] = cb;},
        sendToPlugin(name) {assert.equal(name, "ready");}
    };
    const ClipboardItem = class { constructor(data) {this.data = data;} };
    const window = {Asc: {plugin}, ClipboardItem, addEventListener(name, cb) { this[name] = cb; }};
    run("preview.js", {window, document: {getElementById},
        navigator: {clipboard: {write}}, ClipboardItem, Blob, atob, URL, performance,
        setTimeout: () => 1, clearTimeout() {}, ...overrides});
    plugin.init();
    return {plugin, elements, window};
}

const sample = {width: 2, height: 1, address: "B2:C2", png: "data:image/png;base64,iVBORw0KGgo="};

test("preview, download and automatic image write use the same PNG bytes", async () => {
    const writes = [];
    const {plugin, elements, window} = preview(async ([item]) => writes.push(item.data));
    await plugin.picture(sample);
    await flushWrites();
    assert.equal(elements.status.textContent, "Image copied.");
    assert.equal(elements.save.download, "Selection-B2-C2.png");
    assert.equal(elements.save.href, elements.image.src);
    assert.deepEqual(Object.keys(writes[0]), ["image/png"]);
    const blob = writes[0]["image/png"];
    assert.equal(blob.type, "image/png");
    assert.equal(Buffer.from(await blob.arrayBuffer()).toString("base64"), "iVBORw0KGgo=");
    assert.deepEqual(await resolveObjectURL(elements.image.src).arrayBuffer(), await blob.arrayBuffer());
    window.pagehide();
    assert.equal(resolveObjectURL(elements.image.src), undefined);
});

test("zoom switches between actual pixels and fitting the preview to the window", () => {
    const {elements} = preview();
    let actual = false;
    elements.stage = {classList: {toggle(name) {
        assert.equal(name, "actual");
        actual = !actual;
        return actual;
    }}};
    elements.zoom.onclick();
    assert.equal(elements.zoom.textContent, "Fit to window");
    elements.zoom.onclick();
    assert.equal(elements.zoom.textContent, "Actual pixels");
});

test("a preview that arrives after the timeout waits for manual copy", async () => {
    const writes = [];
    let timeout;
    const {plugin, elements} = preview(async ([item]) => writes.push(item.data), {
        setTimeout(callback, delay) {
            assert.equal(delay, 30000);
            timeout = callback;
            return 1;
        }
    });
    timeout();
    assert.match(elements.message.textContent, /taking longer than expected/);
    await plugin.picture(sample);
    await flushWrites();
    assert.equal(elements.message.hidden, true);
    for (const id of ["image", "zoom", "copy", "save"]) assert.equal(elements[id].hidden, false);
    assert.match(elements.image.src, /^blob:/);
    assert.equal(elements.save.href, elements.image.src);
    assert.equal(writes.length, 0);
    assert.match(elements.status.textContent, /Click Copy image/);
    await elements.copy.onclick();
    assert.equal(writes.length, 1);
    assert.equal(writes[0]["image/png"].type, "image/png");
    assert.equal(elements.status.textContent, "Image copied.");
});

test("the timeout remains active until image decoding finishes", async () => {
    let now = 1000, timeout, finishDecode, writes = 0;
    const {plugin, elements, window} = preview(async () => writes++, {
        performance: {now: () => now},
        setTimeout(callback) { timeout = callback; return 1; },
        clearTimeout() { timeout = null; }
    });
    elements.image.decode = () => new Promise(resolve => { finishDecode = resolve; });
    now += 29950;
    const pending = plugin.picture(sample);
    now += 50;
    timeout?.();
    assert.match(elements.message.textContent, /taking longer than expected/);
    now += 100;
    finishDecode();
    await pending;
    assert.equal(timeout, null);
    assert.equal(writes, 0);
    assert.match(elements.status.textContent, /Click Copy image/);
    await elements.copy.onclick();
    assert.equal(writes, 1);
    window.pagehide();
});

test("the automatic copy deadline holds even when the timer callback is delayed", async () => {
    for (const elapsed of [29999, 30000, 30100]) {
        let now = 1000, writes = 0;
        const {plugin, elements, window} = preview(async () => writes++, {
            performance: {now: () => now}
        });
        elements.image.decode = async () => { now += elapsed; };
        await plugin.picture(sample);
        assert.equal(writes, elapsed < 30000 ? 1 : 0);
        if (elapsed >= 30000) {
            await elements.copy.onclick();
            assert.equal(writes, 1);
        }
        window.pagehide();
    }
});

test("permission refusal leaves export available and manual retry can succeed", async () => {
    let denied = true;
    const {plugin, elements} = preview(async () => { if (denied) throw Error("NotAllowed"); });
    await plugin.picture(sample);
    await flushWrites();
    assert.match(elements.status.textContent, /Click Copy image to allow clipboard access/);
    assert.equal(elements.save.hidden, false);
    await elements.copy.onclick();
    assert.match(elements.status.textContent, /Cannot write an image to the clipboard/);
    denied = false;
    await elements.copy.onclick();
    assert.equal(elements.status.textContent, "Image copied.");
});

test("render errors leave copying unavailable and release failed image URLs", async () => {
    const revoked = [];
    let writes = 0, urls = 0;
    const {plugin, elements, window} = preview(() => writes++, {
        URL: {
            createObjectURL: () => "blob:preview-" + ++urls,
            revokeObjectURL: url => revoked.push(url)
        }
    });
    await plugin.picture({error: "large"});
    assert.match(elements.message.textContent, /too large/);
    await plugin.picture({error: "unrecognized"});
    assert.match(elements.message.textContent, /Unable to render the full range/);
    await plugin.picture({...sample, width: 100});
    assert.equal(elements.copy.hidden, true);
    assert.match(elements.message.textContent, /Unable/);
    assert.deepEqual(revoked, ["blob:preview-1"]);
    elements.image.decode = async () => { throw Error("Invalid image"); };
    await plugin.picture(sample);
    assert.equal(elements.copy.hidden, true);
    assert.match(elements.message.textContent, /Unable/);
    await elements.copy.onclick();
    window.pagehide();
    assert.deepEqual(revoked, ["blob:preview-1", "blob:preview-2"]);
    assert.equal(writes, 0);
});
