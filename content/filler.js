/**
 * 填值编排器
 *
 * 拿到匹配结果后：滚动到视野 → 调对应适配器 → 回读校验 → 打高亮标记。
 * 支持逐条填写（给页面留反应时间）和"仅预览不写入"。
 */
(function (global) {
  'use strict';
  const RAF = (global.RAF = global.RAF || {});
  const A = RAF.adapters;
  const { sleep, norm } = RAF.util;

  function scrollTo(el) {
    try { el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' }); } catch (_) {}
  }

  /** 回读控件当前值，用于校验 */
  function readBack(field) {
    switch (field.kind) {
      case 'text':
      case 'textarea':
      case 'number':
        return field.target.value || '';
      case 'select':
        return field.target.selectedOptions?.[0]?.textContent || field.target.value || '';
      case 'richtext':
        return field.el.textContent || '';
      case 'date':
      case 'month':
        return field.target.value || '';
      case 'datepicker':
      case 'custom-select':
      case 'cascader': {
        const inner = field.el.querySelector('input:not([type="hidden"])');
        return (inner && inner.value) || field.el.textContent || '';
      }
      case 'radio': {
        const name = field.el.getAttribute && field.el.getAttribute('name');
        const scope = name && field.el.form ? field.el.form : document;
        const checked = name
          ? scope.querySelector(`input[type="radio"][name="${CSS.escape(name)}"]:checked`)
          : null;
        if (!checked) return '';
        const lab = checked.closest('label') || checked.parentElement;
        return (lab && lab.textContent) || checked.value || '';
      }
      case 'checkbox':
        return field.el.checked ? (field.el.closest('label')?.textContent || 'true') : '';
      default:
        return field.el.textContent || '';
    }
  }

  function verify(field, value) {
    const got = norm(readBack(field));
    const want = norm(value);
    if (!want) return true;
    if (!got) return false;
    if (got === want) return true;
    if (got.includes(want) || want.includes(got)) return true;
    // 多值（技能/标签）只要命中一部分就算成功
    const parts = String(value).split(/[、,，;；\/]/).map((s) => norm(s)).filter((s) => s.length >= 2);
    if (parts.length > 1) return parts.some((p) => got.includes(p));
    return false;
  }

  /** 单个字段写入 */
  async function fillOne(m) {
    const f = m.field;
    const v = m.value;
    if (v === '' || v == null) return { ok: false, status: 'empty', reason: '简历里没填这项' };

    scrollTo(f.el);
    await sleep(60);

    try {
      switch (f.kind) {
        case 'text':
        case 'number':
          await A.fillText(f.target, v);
          break;
        case 'textarea':
          await A.fillText(f.target, v);
          break;
        case 'select':
          await A.fillSelect(f.target, v);
          break;
        case 'custom-select':
          await A.fillCustomSelect(f.el, v, { multi: /[、,，;；]/.test(String(v)) });
          break;
        case 'cascader':
          await A.fillCascader(f.el, v);
          break;
        case 'date':
        case 'month':
          await A.fillDate(f.target, v);
          break;
        case 'datepicker':
          await A.fillDate(f.target, v, { root: f.el });
          break;
        case 'radio':
          await A.fillRadio(f.el, v);
          break;
        case 'checkbox':
          await A.fillCheckbox(f.el, v);
          break;
        case 'richtext':
          await A.fillRichText(f.el, v);
          break;
        default:
          // 未知控件：先试里面的 input，再试富文本
          const inner = f.el.querySelector && f.el.querySelector('input:not([type="hidden"]):not([type="file"])');
          if (inner) await A.fillText(inner, v);
          else await A.fillRichText(f.el, v);
      }
    } catch (e) {
      return { ok: false, status: 'error', reason: String(e && e.message || e) };
    }

    await sleep(40);
    const ok = verify(f, v);
    return { ok, status: ok ? 'filled' : 'partial', got: readBack(f) };
  }

  function mark(field, status) {
    try {
      const el = field.el.classList ? field.el : field.target;
      el.classList.remove('raf-ok', 'raf-fail', 'raf-partial');
      if (status === 'filled') el.classList.add('raf-ok');
      else if (status === 'partial') el.classList.add('raf-partial');
      else if (status === 'error' || status === 'empty') el.classList.add('raf-fail');
    } catch (_) {}
  }

  function clearMarks() {
    try {
      document.querySelectorAll('.raf-ok,.raf-fail,.raf-partial').forEach((n) =>
        n.classList.remove('raf-ok', 'raf-fail', 'raf-partial')
      );
    } catch (_) {}
  }

  /**
   * 批量填写
   * @param {Array} matches match() 的结果
   * @param {Object} opts {delay:120, dryRun:false, onProgress(fn)}
   */
  async function fillAll(matches, opts = {}) {
    const delay = opts.delay ?? 120;
    const results = [];
    for (let i = 0; i < matches.length; i++) {
      const m = matches[i];
      let r;
      if (opts.dryRun) {
        r = { ok: true, status: 'preview' };
      } else {
        r = await fillOne(m);
      }
      mark(m.field, r.status);
      const row = {
        index: m.field.index,
        label: m.field.label || m.field.placeholder || m.field.name || '(无标签)',
        section: m.field.section,
        resumeField: `${m.item.moduleLabel}.${m.item.label}`,
        path: m.item.path,
        value: String(m.value).slice(0, 80),
        kind: m.field.kind,
        source: m.source,
        score: m.score,
        ...r,
      };
      results.push(row);
      if (opts.onProgress) opts.onProgress(row, i + 1, matches.length);
      if (!opts.dryRun) await sleep(delay);
    }
    return results;
  }

  RAF.filler = { fillAll, fillOne, readBack, verify, mark, clearMarks, scrollTo };
})(typeof window !== 'undefined' ? window : self);
