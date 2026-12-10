(function (plugin) {
    "use strict";
    const action = "copySelectionAsPng";
    const title = "Copy as Picture";
    let dialog;

    function openPreview() {
        if (dialog) {
            dialog.activate(true);
            return;
        }
        const win = dialog = new Asc.PluginWindow();
        win.attachEvent("ready", function () {
            if (dialog !== win) return;
            // callCommand creates a local Asc containing only scope. Use the
            // same SDK command channel without shadowing the renderer namespace.
            plugin.info.recalculate = false;
            plugin.executeCommand("command", "(" + captureSelection.toString() + ")()", function (raw) {
                if (dialog !== win) return;
                let result;
                try { result = JSON.parse(raw); } catch (_) { /* SDK refused command */ }
                win.activate(true);
                win.command("picture", result || {error: "unsupported"});
            });
        });
        win.show({
            url: new URL("preview.html", location.href).href, description: title,
            type: "window", isVisual: true, isModal: true, isViewer: false,
            EditorsSupport: ["cell"], size: [660, 480], buttons: []
        });
    }

    plugin.button = function (id, windowId) {
        if (dialog && (!windowId || windowId === dialog.id)) {
            dialog.close();
            dialog = null;
        }
    };

    plugin.init = function () {
        if (plugin.info.isViewMode) return;
        plugin.attachToolbarMenuClickEvent(action, openPreview);
        plugin.attachContextMenuClickEvent(action, openPreview);
        plugin.attachEditorEvent("onContextMenuShow", function (options) {
            const items = [];
            if (options && ["Selection", "Target", "Cell"].includes(options.type)) {
                items.push({id: action, text: title});
            }
            plugin.executeMethod("AddContextMenuItem", [{guid: plugin.guid, items: items}]);
        });
        plugin.executeMethod("AddToolbarMenuItem", [{
            guid: plugin.guid,
            tabs: [{id: "plugins", items: [{
                id: action, type: "big-button", text: title, hint: title,
                icons: "icon.svg", enableToggle: false
            }]}]
        }]);
    };
})(window.Asc.plugin);
