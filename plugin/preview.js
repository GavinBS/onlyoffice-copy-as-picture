(function (plugin) {
    "use strict";
    const $ = id => document.getElementById(id);
    const copy = $("copy"), save = $("save"), image = $("image"), zoom = $("zoom");
    const status = $("status"), message = $("message");
    const errors = {
        large: "This range is too large. Select fewer cells or reduce the sheet zoom.",
        hidden: "The selected rows or columns are hidden.",
        denied: "Copying is disabled for this document.",
        selection: "Select one rectangular block of cells, excluding whole rows and columns.",
        unsupported: "This editor cannot verify copy permissions or render the selected cells.",
        render: "Unable to render the full range. Try a smaller selection."
    };
    const autoCopyTimeout = 30000;
    let blob, timer, autoCopyDeadline;
    let timedOut = false;

    async function writeImage(auto) {
        if (!blob || copy.disabled) return;
        // Decoding can finish after the deadline but before the timer gets to run.
        if (auto && (timedOut || performance.now() >= autoCopyDeadline)) {
            status.textContent = "Click Copy image to copy the preview to the clipboard.";
            return;
        }
        copy.disabled = true;
        status.textContent = "Copying…";
        try {
            await navigator.clipboard.write([new ClipboardItem({"image/png": blob})]);
            status.textContent = "Image copied.";
        } catch (_) {
            status.textContent = auto && navigator.clipboard && window.ClipboardItem
                ? "Click Copy image to allow clipboard access."
                : "Cannot write an image to the clipboard. Save the PNG instead.";
        } finally {
            copy.disabled = false;
        }
    }

    async function display(result) {
        let url;
        try {
            if (result.error) {
                message.textContent = errors[result.error] || errors.render;
                return;
            }
            const bytes = atob(result.png.split(",")[1]);
            const array = new Uint8Array(bytes.length);
            for (let i = 0; i < array.length; i++) array[i] = bytes.charCodeAt(i);
            blob = new Blob([array], {type: "image/png"});
            url = URL.createObjectURL(blob);
            image.src = url;
            await image.decode();
            if (image.naturalWidth !== result.width || image.naturalHeight !== result.height) throw Error();
        } catch (_) {
            if (url) URL.revokeObjectURL(url);
            blob = null;
            message.textContent = errors.render;
            return;
        } finally {
            clearTimeout(timer);
        }
        $("address").textContent = result.address;
        $("size").textContent = result.width + " × " + result.height + " px";
        save.download = "Selection-" + result.address.replace(/[^a-z0-9]+/gi, "-") + ".png";
        save.href = image.src;
        message.hidden = true;
        image.hidden = zoom.hidden = copy.hidden = save.hidden = false;
        copy.focus();
        writeImage(true);
    }

    plugin.init = function () {
        zoom.onclick = () => {
            const actual = $("stage").classList.toggle("actual");
            zoom.textContent = actual ? "Fit to window" : "Actual pixels";
        };
        copy.onclick = () => writeImage(false);
        plugin.attachEvent("picture", display);
        autoCopyDeadline = performance.now() + autoCopyTimeout;
        timer = setTimeout(() => {
            timedOut = true;
            message.textContent = "Rendering is taking longer than expected. Keep this window open to see the preview.";
        }, autoCopyTimeout);
        plugin.sendToPlugin("ready", {});
    };
    window.addEventListener("pagehide", () => {
        clearTimeout(timer);
        if (blob) URL.revokeObjectURL(image.src);
    });
})(window.Asc.plugin);
