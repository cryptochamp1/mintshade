// Installed only in the trusted main frame. The native channel
// can ask the OS to show a document picker. It cannot read stored files.
((nonce) => {
  function bind(event) {
    if (event.data !== nonce || event.ports.length !== 1) return;
    window.removeEventListener("message", bind);
    install(event.ports[0]);
  }
  function install(port) {
    async function requestSave(link) {
      try {
        const href = link.href;
        let blob;
        if (href.startsWith("blob:")) {
          // Backups and CSV exports are local Blob URLs.
          const response = await fetch(href);
          if (!response.ok) throw Error();
          blob = await response.blob();
        } else {
          // Checkout attachments and receipts are data URLs. Avoid fetching
          // these as the web server intentionally disallows data: connections.
          const comma = href.indexOf(",");
          const header = href.slice(0, comma);
          if (comma < 1 || href.length > 18 * 1024 * 1024) throw Error();
          const type = header.slice(5).split(";")[0];
          if (/;base64$/i.test(header)) {
            const raw = atob(href.slice(comma + 1));
            const bytes = new Uint8Array(raw.length);
            for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
            blob = new Blob([bytes], { type });
          } else {
            blob = new Blob([decodeURIComponent(href.slice(comma + 1))], {
              type,
            });
          }
        }
        if (blob.size > 12 * 1024 * 1024) throw Error();
        const reader = new FileReader();
        reader.onload = () => port.postMessage(reader.result);
        reader.onerror = () => port.postMessage("error");
        reader.readAsDataURL(blob);
      } catch {
        port.postMessage("error");
      }
    }
    const downloadable = (link) =>
      link &&
      link.hasAttribute("download") &&
      (link.protocol === "blob:" || link.protocol === "data:");
    document.addEventListener(
      "click",
      (event) => {
        const link = event.target.closest?.("a[download]");
        if (!downloadable(link)) return;
        event.preventDefault();
        requestSave(link);
      },
      true,
    );
    // A freshly created, detached export link never bubbles to document.
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (downloadable(this)) return void requestSave(this);
      return click.call(this);
    };
  }
  if (nonce === "wk") {
    install(window.webkit.messageHandlers.mintshadeExport);
  } else {
    window.addEventListener("message", bind);
  }
})("__MINTSHADE_NONCE__");
