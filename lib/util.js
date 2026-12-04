/**
 * 通用工具：文本归一化、DOM 辅助、异步等待
 */
(function (global) {
  'use strict';
  const RAF = (global.RAF = global.RAF || {});

  /* 归一化时要清掉的噪音字符：星号（必填标记）、冒号、括号、空格等 */
  const NOISE_RE = /[\s*_＊·•:：、,，.。;；/／\\|｜\-—_()（）\[\]【】{}<>《》"'“”‘’`~!！?？+]/g;

  /**
   * 文本归一化：NFKC 全角转半角 → 去除噪音 → 小写
   * "您的 姓名 *" -> "您的姓名"
   */
  function norm(s) {
    if (s == null) return '';
    return String(s)
      .normalize('NFKC')
      .replace(NOISE_RE, '')
      .toLowerCase()
      .trim();
  }

  /** 去掉尾部常见后缀，"联系电话号码" 与 "联系电话" 视为同一档 */
  function trimSuffix(s) {
    return s.replace(/(号码|编号|名称|地址|内容|时间|日期|方式)$/, '');
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function debounce(fn, ms) {
    let t;
    return function (...a) {
      clearTimeout(t);
      t = setTimeout(() => fn.apply(this, a), ms);
    };
  }

  /** 元素是否"看得见且可交互" */
  function isVisible(el) {
    if (!el || el.nodeType !== 1) return false;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
    if (el.disabled) return false;
    if (el.getAttribute('aria-hidden') === 'true') return false;
    const r = el.getBoundingClientRect();
    // 允许在长页面里被滚动到视口外，但完全塌陷的不算
    if (r.width === 0 && r.height === 0) {
      // 有些自定义控件的真实输入框是 1x1 透明层，交给调用方判断
      return false;
    }
    return true;
  }

  /** 元素是否在文档流里（不被父级隐藏） */
  function isRendered(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.offsetParent === null && getComputedStyle(el).position !== 'fixed') return false;
    return true;
  }

  /** 生成稳定的 CSS 选择器（尽量短、可复现） */
  function cssPath(el) {
    if (!el || el.nodeType !== 1) return '';
    if (el.id && !/^\d/.test(el.id) && el.id.length < 60) return `#${CSS.escape(el.id)}`;
    const parts = [];
    let cur = el;
    let depth = 0;
    while (cur && cur.nodeType === 1 && depth < 6) {
      let seg = cur.tagName.toLowerCase();
      if (cur.id && !/^\d/.test(cur.id)) {
        parts.unshift(`#${CSS.escape(cur.id)}`);
        break;
      }
      const parent = cur.parentElement;
      if (parent) {
        const sibs = Array.from(parent.children).filter((c) => c.tagName === cur.tagName);
        if (sibs.length > 1) {
          const i = sibs.indexOf(cur) + 1;
          seg += `:nth-of-type(${i})`;
        }
      }
      parts.unshift(seg);
      cur = cur.parentElement;
      depth++;
    }
    return parts.join(' > ');
  }

  /** 简易 XPath（用于定位与日志） */
  function xpath(el) {
    if (!el || el.nodeType !== 1) return '';
    if (el.id) return `//*[@id="${el.id}"]`;
    const parts = [];
    let cur = el;
    while (cur && cur.nodeType === 1) {
      let idx = 1;
      let sib = cur.previousElementSibling;
      while (sib) {
        if (sib.tagName === cur.tagName) idx++;
        sib = sib.previousElementSibling;
      }
      parts.unshift(`${cur.tagName.toLowerCase()}[${idx}]`);
      cur = cur.parentElement;
    }
    return '/' + parts.join('/');
  }

  /** 从 Date / "2020-09" / "2020年9月" 归一成表单常见格式 */
  function fmtDate(v, fmt) {
    if (!v) return '';
    const s = String(v).trim();
    fmt = fmt || 'auto';
    const m = s.match(/(\d{4})\s*[年\-/.]\s*(\d{1,2})?\s*[月\-/.]?\s*(\d{1,2})?/);
    if (!m) return s;
    const y = m[1];
    const mo = m[2] ? String(m[2]).padStart(2, '0') : '';
    const d = m[3] ? String(m[3]).padStart(2, '0') : '';
    if (fmt === 'ym') return `${y}-${mo || '01'}`;
    if (fmt === 'ymd') return `${y}-${mo || '01'}-${d || '01'}`;
    // auto：原串里有日就用日期，没有就年月
    return d ? `${y}-${mo || '01'}-${d}` : `${y}-${mo || '01'}`;
  }

  /** 中文数字 / "三年" → 数字 */
  function toNumber(v) {
    if (v == null) return '';
    const s = String(v).trim();
    const m = s.match(/\d+(\.\d+)?/);
    return m ? m[0] : s;
  }

  RAF.util = { norm, trimSuffix, sleep, debounce, isVisible, isRendered, cssPath, xpath, fmtDate, toNumber };
})(typeof window !== 'undefined' ? window : self);
