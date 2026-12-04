/**
 * MAIN world 桥接脚本
 *
 * content script 跑在隔离环境，拿不到页面自己的 JS 对象（CKEDITOR / tinyMCE / 各种实例）。
 * 这个文件以 MAIN world 注入，专门负责调用页面里的富文本实例 API。
 * 与 content script 通过 window.postMessage 通信。
 */
(function () {
  'use strict';
  if (window.__rafBridgeReady) return;
  window.__rafBridgeReady = true;

  function setCKEditor(html) {
    try {
      // CKEditor 4
      if (window.CKEDITOR && window.CKEDITOR.instances) {
        let ok = false;
        Object.keys(window.CKEDITOR.instances).forEach((k) => {
          const inst = window.CKEDITOR.instances[k];
          if (inst && typeof inst.setData === 'function') { inst.setData(html); ok = true; }
        });
        if (ok) return true;
      }
      // CKEditor 5
      const nodes = document.querySelectorAll('.ck-editor__editable');
      if (nodes.length && window.CKEDITOR && window.CKEDITOR.instances) return false;
    } catch (_) {}
    return false;
  }

  function setTinyMCE(html) {
    try {
      if (window.tinyMCE && window.tinyMCE.editors) {
        const eds = window.tinyMCE.editors || [];
        eds.forEach((ed) => { if (ed && typeof ed.setContent === 'function') ed.setContent(html); });
        return eds.length > 0;
      }
    } catch (_) {}
    return false;
  }

  function setBySelector(selector, html) {
    const el = document.querySelector(selector);
    if (!el) return false;
    el.innerHTML = html;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }

  window.addEventListener('message', function (ev) {
    if (!ev.data || ev.data.__raf !== 'ckeditor-set') return;
    const html = ev.data.data || '';
    let done = false;
    done = setCKEditor(html) || done;
    done = setTinyMCE(html) || done;
    window.postMessage({ __raf: 'ckeditor-set-result', ok: done }, '*');
  });

  window.addEventListener('message', function (ev) {
    if (!ev.data || ev.data.__raf !== 'set-html') return;
    const ok = setBySelector(ev.data.selector, ev.data.html);
    window.postMessage({ __raf: 'set-html-result', ok }, '*');
  });
})();
