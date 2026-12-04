/**
 * 控件适配器
 *
 * 现代招聘页基本都是 React / Vue 渲染，直接 `el.value = x` 不生效 ——
 * 框架只认自己挂的 value setter + input 事件。
 * 这里统一走「原生原型 setter + 派发 input/change」这条路，
 * 再针对 Ant Design / Element UI / Arco / Next / iView / layui / select2
 * 的下拉、级联、日期、富文本做点击式填充。
 */
(function (global) {
  'use strict';
  const RAF = (global.RAF = global.RAF || {});
  const { sleep, norm } = RAF.util;

  /* ---------------------- 基础：原生 setter ---------------------- */

  const PROTO_SETTER = {
    input: Object.getOwnPropertyDescriptor(global.HTMLInputElement?.prototype || {}, 'value')?.set,
    textarea: Object.getOwnPropertyDescriptor(global.HTMLTextAreaElement?.prototype || {}, 'value')?.set,
    select: Object.getOwnPropertyDescriptor(global.HTMLSelectElement?.prototype || {}, 'value')?.set,
  };

  function nativeSet(el, value) {
    let setter = null;
    if (el instanceof HTMLInputElement) setter = PROTO_SETTER.input;
    else if (el instanceof HTMLTextAreaElement) setter = PROTO_SETTER.textarea;
    else if (el instanceof HTMLSelectElement) setter = PROTO_SETTER.select;
    if (setter) setter.call(el, value);
    else el.value = value;
    // 顺手同步 attribute，某些老系统会读它
    try { el.setAttribute('value', value); } catch (_) {}
  }

  function fireInput(el) {
    el.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
    el.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));
  }

  function fireBlur(el) {
    el.dispatchEvent(new FocusEvent('blur', { bubbles: false }));
    el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  }

  async function focusEl(el) {
    try { el.focus({ preventScroll: false }); } catch (_) { try { el.focus(); } catch (_) {} }
    el.dispatchEvent(new FocusEvent('focus', { bubbles: true }));
    el.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    await sleep(30);
  }

  /* ---------------------- 文本类 ---------------------- */

  async function fillText(el, value) {
    await focusEl(el);
    nativeSet(el, value);
    fireInput(el);
    await sleep(20);
    fireBlur(el);
    return Boolean(el.value);
  }

  /** 逐字符模拟真实输入（对付只认键盘事件的控件） */
  async function typeInto(el, value, charDelay = 35) {
    await focusEl(el);
    nativeSet(el, '');
    el.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(60);
    let acc = '';
    for (const ch of String(value)) {
      el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: ch }));
      el.dispatchEvent(new KeyboardEvent('keypress', { bubbles: true, cancelable: true, key: ch }));
      acc += ch;
      nativeSet(el, acc);
      el.dispatchEvent(new InputEvent('input', { bubbles: true, data: ch, inputType: 'insertText' }));
      el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, cancelable: true, key: ch }));
      await sleep(charDelay);
    }
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }

  /* ---------------------- 原生下拉 ---------------------- */

  async function fillSelect(el, value) {
    const opts = Array.from(el.options || []);
    if (!opts.length) return false;
    const nv = norm(value);
    let hit = opts.find((o) => norm(o.value) === nv) ||
      opts.find((o) => norm(o.textContent) === nv) ||
      opts.find((o) => norm(o.textContent).includes(nv)) ||
      opts.find((o) => nv.includes(norm(o.textContent)) && norm(o.textContent).length >= 2);
    if (!hit) return false;
    await focusEl(el);
    el.selectedIndex = opts.indexOf(hit);
    nativeSet(el, hit.value);
    fireInput(el);
    await sleep(20);
    fireBlur(el);
    return true;
  }

  /* ---------------------- 自定义下拉（Ant / Element / ...） ---------------------- */

  const DROPDOWN_SEL = [
    '.ant-select-dropdown', '.ant-cascader-dropdown', '.ant-picker-dropdown',
    '.el-select-dropdown', '.el-cascader__dropdown', '.el-picker__popper', '.el-popper',
    '.arco-select-dropdown', '.arco-picker-container',
    '.next-menu', '.next-overlay-inner',
    '.ivu-select-dropdown', '.ivu-cascader-dropdown',
    '.layui-anim', '.select2-drop', '.chosen-drop',
    '.MuiPopover-root', '.MuiMenu-list', '.MuiAutocomplete-popper',
    '[role="listbox"]', '.v-select-list', '.vs__dropdown-menu',
  ].join(', ');

  const OPTION_SEL = [
    '[role="option"]',
    '.ant-select-item-option',
    '.ant-cascader-menu-item',
    '.el-select-dropdown__item',
    '.el-cascader-node',
    '.el-cascader-node__label',
    '.arco-select-option',
    '.next-menu-item',
    '.ivu-select-item',
    '.ivu-cascader-menu-item',
    '.select2-results__option',
    '.chosen-results li',
    '.MuiMenuItem-root',
    '.vs__dropdown-option',
    'li',
  ].join(', ');

  function visibleDropdowns() {
    return Array.from(document.querySelectorAll(DROPDOWN_SEL)).filter((d) => {
      const s = getComputedStyle(d);
      if (s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0') return false;
      const r = d.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
  }

  function dropdownOptions() {
    const out = [];
    visibleDropdowns().forEach((d) => {
      d.querySelectorAll(OPTION_SEL).forEach((o) => {
        const r = o.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) return;
        if (o.getAttribute('aria-disabled') === 'true') return;
        const t = (o.textContent || '').trim();
        if (!t || t.length > 40) return;
        out.push({ el: o, text: t });
      });
    });
    return out;
  }

  function clickEl(el) {
    const r = el.getBoundingClientRect();
    const opts = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
    el.dispatchEvent(new MouseEvent('mousedown', opts));
    el.dispatchEvent(new MouseEvent('mouseup', opts));
    el.dispatchEvent(new MouseEvent('click', opts));
  }

  /** 点击打开下拉 → 等浮层出现 → 点匹配项 */
  async function fillCustomSelect(rootEl, value, opts = {}) {
    const inner = rootEl.querySelector('input') || rootEl.querySelector('[role="combobox"]') || rootEl;
    const before = dropdownOptions().length;

    clickEl(inner.matches('input') ? inner : rootEl);
    await sleep(opts.wait || 260);

    // 有些需要点箭头
    if (dropdownOptions().length <= before) {
      const arrow = rootEl.querySelector('.ant-select-arrow, .el-input__suffix, .el-select__caret, .arco-select-arrow, .ivu-arrow, .select2-arrow, .layui-edge, .next-icon');
      if (arrow) { clickEl(arrow); await sleep(opts.wait || 260); }
    }

    const nv = norm(value);
    // 多值（技能标签）支持按顿号/逗号切分，逐个选
    const parts = String(value).split(/[、,，;；\/]/).map((s) => s.trim()).filter(Boolean);
    let ok = false;

    for (const part of (opts.multi ? parts : [String(value)])) {
      const pn = norm(part);
      let cands = dropdownOptions();
      let hit = cands.find((o) => norm(o.text) === pn) ||
        cands.find((o) => norm(o.text).includes(pn)) ||
        cands.find((o) => pn.includes(norm(o.text)) && norm(o.text).length >= 2);

      if (!hit && cands.length) {
        // 试试先输入过滤
        if (inner && inner.matches('input, textarea')) {
          await typeInto(inner, part, 20);
          await sleep(300);
          cands = dropdownOptions();
          hit = cands.find((o) => norm(o.text) === pn) || cands.find((o) => norm(o.text).includes(pn));
        }
      }
      if (hit) {
        clickEl(hit.el);
        await sleep(180);
        ok = true;
      }
      if (opts.multi) await sleep(120);
    }

    if (!ok) {
      // 关闭浮层，别挡着后面的字段
      document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await sleep(60);
      // 兜底：直接写内部 input（部分只读展示型下拉至少能显示出来）
      if (inner && inner.matches('input, textarea')) await fillText(inner, value);
    }
    return ok;
  }

  /* ---------------------- 级联选择（省市区 / 学校） ---------------------- */

  async function fillCascader(rootEl, value) {
    const parts = String(value).split(/[\/、,，\s>]+/).map((s) => s.trim()).filter(Boolean);
    const inner = rootEl.querySelector('input') || rootEl;
    clickEl(inner);
    await sleep(300);

    for (const part of parts) {
      const pn = norm(part);
      const cands = dropdownOptions();
      const hit = cands.find((o) => norm(o.text) === pn) || cands.find((o) => norm(o.text).includes(pn));
      if (!hit) break;
      clickEl(hit.el);
      await sleep(280);
    }

    // 点确定按钮（部分级联有）
    const confirm = document.querySelector('.ant-cascader-ok, .el-cascader__confirm, .arco-cascader-btn-ok');
    if (confirm) { clickEl(confirm); await sleep(120); }

    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    return true;
  }

  /* ---------------------- 日期 / 日期选择器 ---------------------- */

  async function fillDate(el, value, opts = {}) {
    // 1) 原生 date/month input
    if (el.matches && el.matches('input[type="date"],input[type="month"],input[type="datetime-local"]')) {
      const v = RAF.util.fmtDate(value, el.type === 'month' ? 'ym' : 'ymd');
      await focusEl(el);
      nativeSet(el, v);
      fireInput(el);
      await sleep(40);
      fireBlur(el);
      return el.value === v || Boolean(el.value);
    }

    // 2) 日期选择器外壳：先试直接写内部 input + 回车
    const root = opts.root || el;
    const inner = root.querySelector && root.querySelector('input:not([type="hidden"])');
    if (!inner) return false;

    const v = RAF.util.fmtDate(value, 'auto');
    await focusEl(inner);
    nativeSet(inner, v);
    fireInput(inner);
    // 回车确认
    ['keydown', 'keypress', 'keyup'].forEach((t) =>
      inner.dispatchEvent(new KeyboardEvent(t, { bubbles: true, cancelable: true, key: 'Enter', code: 'Enter', keyCode: 13 }))
    );
    await sleep(260);

    if (norm(inner.value).includes(norm(v).replace(/-/g, '')) || inner.value === v) return true;

    // 3) 直接写不进去 → 逐字输入 + 回车
    await typeInto(inner, v, 30);
    ['keydown', 'keyup'].forEach((t) =>
      inner.dispatchEvent(new KeyboardEvent(t, { bubbles: true, cancelable: true, key: 'Enter', code: 'Enter', keyCode: 13 }))
    );
    await sleep(240);

    // 4) 还不行就打开面板点"今天/确定"
    if (!inner.value) {
      const ok = document.querySelector('.ant-picker-ok button, .el-picker__confirm, .arco-picker-btn-ok');
      if (ok) { clickEl(ok); await sleep(120); }
    }
    return Boolean(inner.value);
  }

  /* ---------------------- 单选 / 复选 ---------------------- */

  async function fillRadio(fieldEl, value) {
    const nv = norm(value);
    const name = fieldEl.getAttribute && fieldEl.getAttribute('name');
    const scope = name && fieldEl.form
      ? fieldEl.form
      : (fieldEl.closest('fieldset, .el-form-item, .ant-form-item, .radio-group, .el-radio-group, .ant-radio-group, [role="radiogroup"], form, body') || document);
    const radios = Array.from(scope.querySelectorAll(
      name ? `input[type="radio"][name="${CSS.escape(name)}"]` : 'input[type="radio"]'
    ));
    if (!radios.length) return false;

    let hit = radios.find((r) => norm(r.value) === nv) ||
      radios.find((r) => {
        const lab = (r.closest('label') || r.parentElement || {}).textContent || '';
        return norm(lab) === nv;
      }) ||
      radios.find((r) => {
        const lab = (r.closest('label') || r.parentElement || {}).textContent || '';
        return norm(lab).includes(nv) || nv.includes(norm(lab));
      });
    if (!hit) return false;

    await focusEl(hit);
    clickEl(hit);
    if (hit.checked !== true) { hit.checked = true; fireInput(hit); }
    hit.dispatchEvent(new Event('click', { bubbles: true }));
    await sleep(60);
    return hit.checked;
  }

  async function fillCheckbox(fieldEl, value) {
    const truthy = /^(是|有|true|yes|y|1|需要|接受)$/i.test(String(value).trim());
    const want = truthy;
    if (fieldEl.checked === want) return true;
    await focusEl(fieldEl);
    clickEl(fieldEl);
    if (fieldEl.checked !== want) {
      // 某些框架拦截了 click，直接改 checked 再派发
      const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'checked');
      if (proto && proto.set) proto.set.call(fieldEl, want);
      else fieldEl.checked = want;
      fireInput(fieldEl);
    }
    await sleep(60);
    return fieldEl.checked === want;
  }

  /* ---------------------- 富文本 ---------------------- */

  async function fillRichText(el, value) {
    // CKEditor / Quill / wangEditor / TinyMCE 都认 innerHTML + input
    const html = String(value)
      .split(/\r?\n/)
      .filter((l) => l.trim())
      .map((l) => `<p>${l.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))}</p>`)
      .join('');
    await focusEl(el);
    el.innerHTML = html || `<p>${value}</p>`;
    el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    await sleep(80);
    fireBlur(el);

    // CKEditor 5 走 postMessage 桥接（isolated world 拿不到页面 JS）
    try {
      window.postMessage({ __raf: 'ckeditor-set', data: html }, '*');
    } catch (_) {}
    return true;
  }

  RAF.adapters = {
    nativeSet, fireInput, fireBlur, focusEl, clickEl,
    fillText, typeInto, fillSelect, fillCustomSelect, fillCascader,
    fillDate, fillRadio, fillCheckbox, fillRichText,
    dropdownOptions, visibleDropdowns,
  };
})(typeof window !== 'undefined' ? window : self);
