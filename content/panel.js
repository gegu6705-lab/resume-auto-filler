/**
 * 页面悬浮面板
 *
 * 直接在招聘页上操作，不用反复开弹窗：扫描 → 看匹配数 → 一键填写。
 * 列表可点，点了就滚到那个字段并高亮，方便人工核对。
 */
(function (global) {
  'use strict';
  const RAF = (global.RAF = global.RAF || {});
  const ROOT_ID = 'raf-autofill-panel';

  let root = null;
  let state = { fields: [], matches: [], results: [], busy: false, aiEnabled: false };
  const handlers = {};

  function el(tag, cls, html) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }

  function build() {
    if (root) return root;
    root = el('div');
    root.id = ROOT_ID;
    root.setAttribute('data-raf-own', '1');

    /* --- header --- */
    const head = el('div', 'raf-head');
    head.appendChild(el('span', 'raf-dot'));
    head.appendChild(el('span', 'raf-title', '简历自动填写'));
    const btnMin = el('button', 'raf-iconbtn', '−');
    btnMin.title = '收起';
    btnMin.onclick = () => toggleBody();
    const btnClose = el('button', 'raf-iconbtn', '×');
    btnClose.title = '关闭';
    btnClose.onclick = () => hide();
    head.appendChild(btnMin);
    head.appendChild(btnClose);
    root.appendChild(head);

    /* --- body --- */
    const body = el('div', 'raf-body');
    body.id = 'raf-panel-body';
    root.appendChild(body);
    root._body = body;

    /* 拖拽 */
    let dragging = false, sx = 0, sy = 0, ox = 0, oy = 0;
    head.addEventListener('mousedown', (e) => {
      if (e.target.classList.contains('raf-iconbtn')) return;
      dragging = true;
      const r = root.getBoundingClientRect();
      sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top;
      root.style.left = ox + 'px';
      root.style.top = oy + 'px';
      root.style.right = 'auto';
      root.style.bottom = 'auto';
      e.preventDefault();
    });
    document.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      root.style.left = ox + (e.clientX - sx) + 'px';
      root.style.top = oy + (e.clientY - sy) + 'px';
    });
    document.addEventListener('mouseup', () => (dragging = false));

    document.documentElement.appendChild(root);
    render();
    return root;
  }

  function toggleBody() {
    if (!root) return;
    const b = root._body;
    b.style.display = b.style.display === 'none' ? '' : 'none';
  }

  function show() {
    build();
    root.style.display = 'flex';
  }
  function hide() {
    if (root) root.style.display = 'none';
  }
  function isVisible() {
    return root && root.style.display !== 'none';
  }
  function toggle() {
    isVisible() ? hide() : show();
  }

  function render() {
    if (!root) return;
    const body = root._body;
    body.innerHTML = '';

    const { fields, matches, results, busy, aiEnabled, message } = state;

    if (message) {
      body.appendChild(el('div', 'raf-mini', message));
    }

    /* 统计 */
    const filled = results.filter((r) => r.status === 'filled').length;
    const partial = results.filter((r) => r.status === 'partial').length;
    const failed = results.filter((r) => r.status === 'error' || r.status === 'empty').length;
    const stat = el('div', 'raf-stat');
    stat.innerHTML = `
      <div class="raf-chip"><b>${fields.length}</b>识别字段</div>
      <div class="raf-chip green"><b>${matches.length}</b>已匹配</div>
      <div class="raf-chip ${failed ? 'red' : filled || partial ? 'green' : ''}"><b>${filled + partial}</b>已填写</div>
    `;
    body.appendChild(stat);

    if (busy) {
      const p = el('div', 'raf-progress');
      const bar = el('i');
      p.appendChild(bar);
      body.appendChild(p);
      body._bar = bar;
    }

    /* 操作按钮 */
    const acts = el('div', 'raf-actions');
    const bScan = el('button', 'raf-btn ghost', '重新扫描');
    bScan.disabled = busy;
    bScan.onclick = () => handlers.onScan && handlers.onScan();

    const bFill = el('button', 'raf-btn primary', busy ? '填写中…' : '一键填写');
    bFill.disabled = busy || !matches.length;
    bFill.onclick = () => handlers.onFill && handlers.onFill();

    acts.appendChild(bScan);
    acts.appendChild(bFill);

    if (aiEnabled) {
      const bAI = el('button', 'raf-btn ai', 'AI 补匹配');
      bAI.disabled = busy || !fields.length;
      bAI.title = '本地没匹配上的字段，交给 AI 判断（用你自己的 API Key）';
      bAI.onclick = () => handlers.onAI && handlers.onAI();
      const row2 = el('div', 'raf-actions');
      row2.appendChild(bAI);
      const bOpt = el('button', 'raf-btn ghost', '设置');
      bOpt.onclick = () => handlers.onOptions && handlers.onOptions();
      row2.appendChild(bOpt);
      body.appendChild(acts);
      body.appendChild(row2);
    } else {
      const row2 = el('div', 'raf-actions');
      const bOpt = el('button', 'raf-btn ghost', '简历 / 设置');
      bOpt.onclick = () => handlers.onOptions && handlers.onOptions();
      row2.appendChild(bOpt);
      const bClear = el('button', 'raf-btn ghost', '清除标记');
      bClear.onclick = () => handlers.onClear && handlers.onClear();
      row2.appendChild(bClear);
      body.appendChild(acts);
      body.appendChild(row2);
    }

    /* 列表 */
    const list = el('div', 'raf-list');
    const rows = results.length ? results : matches.map((m) => ({
      label: m.field.label || m.field.placeholder || m.field.name || '(无标签)',
      resumeField: `${m.item.moduleLabel}.${m.item.label}`,
      value: m.value,
      status: 'pending',
      field: m.field,
    }));

    if (!rows.length) {
      body.appendChild(el('div', 'raf-empty', '还没扫描到表单字段。<br>点「重新扫描」试试，或先滚动页面让表单加载出来。'));
    } else {
      rows.slice(0, 200).forEach((r) => {
        const row = el('div', 'raf-row ' + (r.status === 'filled' ? 'ok' : r.status === 'partial' ? 'partial' : ['error', 'empty', 'fail'].includes(r.status) ? 'fail' : ''));
        row.appendChild(el('span', 'raf-dot2'));
        const lbl = el('div', 'raf-lbl');
        lbl.innerHTML = `${escapeHtml(String(r.label).slice(0, 24))}<i>← ${escapeHtml(String(r.resumeField || '').slice(0, 28))}</i>`;
        row.appendChild(lbl);
        row.appendChild(el('span', 'raf-val', escapeHtml(String(r.value || '').slice(0, 18))));
        row.title = `${r.label} ← ${r.resumeField}\n值：${r.value}`;
        row.onclick = () => {
          if (r.field) {
            RAF.filler.scrollTo(r.field.el);
            RAF.filler.mark(r.field, 'target');
            r.field.el.classList && r.field.el.classList.add('raf-target');
            setTimeout(() => r.field.el.classList && r.field.el.classList.remove('raf-target'), 1600);
          }
        };
        list.appendChild(row);
      });
      body.appendChild(list);
    }

    body.appendChild(el('div', 'raf-hint',
      '本地匹配不消耗任何额度。标黄=已写入但回读不一致，点列表项可定位核对。'));
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function setProgress(done, total) {
    if (root && root._body && root._body._bar) {
      root._body._bar.style.width = Math.round((done / Math.max(total, 1)) * 100) + '%';
    }
  }

  function update(patch) {
    state = Object.assign({}, state, patch);
    render();
  }

  function on(name, fn) {
    handlers[name] = fn;
  }

  RAF.panel = { show, hide, toggle, isVisible, update, on, setProgress, get state() { return state; } };
})(typeof window !== 'undefined' ? window : self);
