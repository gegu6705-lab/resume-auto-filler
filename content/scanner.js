/**
 * 表单扫描引擎
 *
 * 职责：把页面上乱七八糟的控件（原生 / Ant Design / Element UI / 各种自研招聘系统）
 * 统一抽成一份结构化字段清单，供后续匹配与填充使用。
 *
 * 关键点：
 *  1. 标签提取要狠 —— label[for] / 包裹 label / aria / placeholder / name /
 *     表格左邻格 / 表单项容器文本 / 邻近文本，逐级兜底。
 *  2. 段落上下文（section）—— "开始时间" 在教育段和在工作段含义不同，靠它消歧。
 *  3. 单选/复选按 name 归组，整组当作一个字段。
 */
(function (global) {
  'use strict';
  const RAF = (global.RAF = global.RAF || {});
  const { norm, cssPath, xpath, isVisible } = RAF.util;

  /* ------------------------------ 选择器 ------------------------------ */

  const BASE_SELECTOR = [
    'input',
    'select',
    'textarea',
    '[contenteditable="true"]',
    '[contenteditable=""]',
    '[role="combobox"]',
    '[role="listbox"]',
    '[role="radiogroup"]',
  ].join(', ');

  // 常见 UI 框架的自定义控件外壳
  const WIDGET_SELECTOR = [
    '.ant-select', '.ant-cascader', '.ant-picker', '.ant-input-number',
    '.el-select', '.el-cascader', '.el-date-editor', '.el-input-number',
    '.arco-select', '.arco-picker',
    '.next-select', '.next-date-picker',
    '.ivu-select', '.ivu-date-picker',
    '.layui-form-select', '.layui-input',
    '.select2', '.chosen-container',
    '.el-tree-select', '.v-select',
    '.MuiSelect-root', '.MuiTextField-root',
    '.ck-editor__editable', '.cke_editable', '.ql-editor', '.w-e-text-container',
    '.tox-edit-area', '.ProseMirror',
  ].join(', ');

  /* 明显不该填的东西。
     ⚠️ 英文词必须带词边界：早先直接写 /chat/ 会把 name="wechat" 的微信号字段误杀。 */
  const SKIP_CN_RE = /(搜索|查询|筛选|验证码|校验码|图形码|短信码|验证问题|请输入问题)/;
  const SKIP_LATIN_RE = /(^|[^a-z0-9])(search|query|keyword|captcha|verifycode|verification|recaptcha)[a-z0-9]*([^a-z0-9]|$)/i;

  function isSkipHint(s) {
    if (!s) return false;
    return SKIP_CN_RE.test(s) || SKIP_LATIN_RE.test(s);
  }

  /**
   * 搜索框识别 —— 必须"双证据"才判定，否则很容易误伤真实表单字段。
   * （真实招聘表单里也可能出现 placeholder="请输入公司名称"）
   *
   * 证据 A：placeholder 形如「请输入…」，也就是没有独立标签、靠占位符描述
   * 证据 B：DOM 结构上有搜索语义 —— 容器 class/id 含 search，或旁边有"搜索"按钮
   */
  function isSearchBox(el, placeholder) {
    const ph = String(placeholder || (el.getAttribute && el.getAttribute('placeholder')) || '').trim();
    if (!/^请输入|^搜索|^search/i.test(ph)) return false;

    // 证据 A2：占位符用「/」「、」列举多个可搜索维度。
    // 搜索框才这么写（"请输入公司/岗位名称"），真实表单字段只会写单一维度（"请输入公司名称"）。
    const multiDim = /^请输入[^，,。]{2,24}[\/、][^，,。]{2,24}/.test(ph);
    if (multiDim) return true;

    // 证据 B：DOM 上有搜索语义
    let cur = el;
    for (let d = 0; d < 4 && cur; d++) {
      const cls = String(
        (cur.className && typeof cur.className === 'string' ? cur.className : '') + ' ' + (cur.id || '')
      );
      if (/search|搜索|keyword|query/i.test(cls)) return true;

      const scope = cur.parentElement;
      if (scope) {
        const btn = scope.querySelector('button, .btn, a[role="button"], [role="button"], [class*="search"], [class*="Search"]');
        if (btn) {
          const txt = String(btn.textContent || '').trim();
          const bcls = String(btn.className && typeof btn.className === 'string' ? btn.className : '');
          if (/搜索|search/i.test(txt) || /search/i.test(bcls)) return true;
        }
      }
      cur = cur.parentElement;
    }
    return false;
  }

  // 自定义控件的外壳（填充时要点击外壳，而不是里面的展示用 input）
  const SHELL_SEL = [
    '.ant-select', '.ant-cascader', '.ant-picker',
    '.el-select', '.el-cascader', '.el-date-editor',
    '.arco-select', '.arco-cascader', '.arco-picker',
    '.next-select', '.next-date-picker',
    '.ivu-select', '.ivu-cascader', '.ivu-date-picker',
    '.layui-form-select', '.select2', '.chosen-container',
    '.MuiSelect-root', '.v-select',
  ].join(', ');

  const DATE_SHELL_SEL = '.ant-picker,.el-date-editor,.arco-picker,.next-date-picker,.ivu-date-picker,.layui-laydate';

  /* --------------------------- 标签提取 --------------------------- */

  const MAX_TEXT = 120;

  function cleanText(s) {
    if (!s) return '';
    return String(s).replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
  }

  /** 取元素自身及最近祖先的表单项文本（去掉控件自己输入的值） */
  function labelFromWrapper(el) {
    const ITEM_SELECTORS = [
      '.ant-form-item', '.el-form-item', '.ivu-form-item', '.arco-form-item',
      '.next-form-item', '.form-item', '.form-group', '.field', '.control-group',
      '.layui-form-item', '.MuiFormControl-root', '.formItem',
      '.form_row', '.row-item', '.item-row', '.input-row', '.cell', '.form-cell',
      'td', 'th', 'li', '.el-col', '.ant-col',
    ];
    let cur = el;
    for (let depth = 0; depth < 8 && cur; depth++) {
      for (const sel of ITEM_SELECTORS) {
        const box = cur.matches && cur.matches(sel) ? cur : cur.closest && cur.closest(sel);
        if (box && box.contains(el)) {
          // 优先找容器内专门的 label 节点
          const l = box.querySelector(
            'label, .ant-form-item-label, .el-form-item__label, .ivu-form-item-label,' +
            '.arco-form-item-label, .next-form-item-label, .form-label, .label,.control-label,.field-label,.title,.name,.key'
          );
          if (l) {
            const t = cleanText(l.textContent);
            if (t && t.length <= 30) return t;
          }
          // 否则取容器自己的文本，但剥掉输入控件里的值
          const clone = box.cloneNode(true);
          clone.querySelectorAll('input,select,textarea,[contenteditable]').forEach((n) => n.remove());
          const t = cleanText(clone.textContent);
          if (t && t.length <= 40) return t;
        }
      }
      cur = cur.parentElement;
    }
    return '';
  }

  /** 表格布局：找同一行左侧单元格文本 */
  function labelFromTable(el) {
    const td = el.closest('td, th');
    if (!td) return '';
    let prev = td.previousElementSibling;
    let guard = 0;
    while (prev && guard++ < 4) {
      const t = cleanText(prev.textContent);
      if (t && t.length <= 30) return t;
      prev = prev.previousElementSibling;
    }
    return '';
  }

  /** 前一个兄弟节点文本（很多自研系统就是 span + input 平铺） */
  function labelFromPrevSibling(el) {
    let prev = el.previousElementSibling;
    let guard = 0;
    while (prev && guard++ < 3) {
      const t = cleanText(prev.textContent);
      if (t && t.length <= 30) return t;
      prev = prev.previousElementSibling;
    }
    return '';
  }

  /**
   * 段落上下文：在元素之前、且与之同处一个表单作用域内的"最近一个标题"。
   *
   * 早先的写法是"往上逐层 querySelector 第一个标题"，结果在长页面上会抓到页面最顶部
   * 的大标题（例如"一、基本信息"），给后面所有模块都带上错误的段落归属，
   * 反而触发跨模块惩罚分。改成按文档顺序找最近的前置标题。
   */
  const HEADING_SEL = 'h1,h2,h3,h4,h5,h6,legend,.panel-title,.card-title,.section-title,.form-title,.module-title,.ant-divider-inner-text,.step-title,.block-title,.subtitle';

  function sectionOf(el) {
    // 作用域收敛在 <form>/<fieldset> 里；没有就退回 body。
    // （刻意不用 [class*="form"] 这类模糊选择器 —— 会命中 .form-item 把作用域压没）
    const scope = (el.closest && el.closest('form,fieldset')) || document.body;
    if (!scope) return '';
    const headings = scope.querySelectorAll(HEADING_SEL);
    let best = '';
    for (const h of headings) {
      // h 出现在 el 之前 ⇒ el 在 h 之后
      if (h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) {
        const t = cleanText(h.textContent);
        if (t && t.length <= 30) best = t;
      }
    }
    return best;
  }

  /**
   * 单选/复选按钮组：单个 input 的包裹 label 往往是"选项文字"（男/女），
   * 不是字段名。真正的字段名在同名按钮组的公共容器里。
   */
  function labelForGroup(el) {
    const name = el.getAttribute && el.getAttribute('name');
    if (!name) return '';
    const all = Array.from(document.querySelectorAll(`input[name="${CSS.escape(name)}"]`));
    if (all.length < 2) return '';

    // 最近公共祖先
    let common = all[0];
    for (let i = 1; i < all.length; i++) {
      const b = all[i];
      while (common && !common.contains(b)) common = common.parentElement;
      if (!common) return '';
    }
    if (!common || common === document.body) return '';

    // 容器文本里去掉所有选项 label 和输入控件，剩下的就是字段名
    const clone = common.cloneNode(true);
    clone.querySelectorAll('input,select,textarea,label').forEach((n) => n.remove());
    const t = cleanText(clone.textContent);
    if (t && t.length <= 30) return t;

    // 退一步：容器外面找
    const prev = labelFromPrevSibling(common);
    if (prev) return prev;
    return '';
  }

  function extractLabel(el, kind) {
    const cands = [];
    const isChoice = kind === 'radio' || kind === 'checkbox';

    if (isChoice) {
      const g = labelForGroup(el);
      if (g) cands.push({ text: g, w: 92 });
    }

    // 1) aria
    const aria = el.getAttribute('aria-label');
    if (aria) cands.push({ text: aria, w: 100 });

    const labelledby = el.getAttribute('aria-labelledby');
    if (labelledby) {
      const t = labelledby.split(/\s+/).map((id) => {
        const n = document.getElementById(id);
        return n ? cleanText(n.textContent) : '';
      }).filter(Boolean).join(' ');
      if (t) cands.push({ text: t, w: 95 });
    }

    // 2) label[for]
    if (el.id) {
      const l = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (l) {
        const t = cleanText(l.textContent);
        if (t) cands.push({ text: t, w: 90 });
      }
    }

    // 3) 包裹 label（单选/复选时它装的是选项文字，权重压到最低）
    const wrap = el.closest('label');
    if (wrap) {
      const t = cleanText(wrap.textContent);
      if (t) cands.push({ text: t, w: isChoice ? 12 : 85 });
    }

    // 4) 容器 / 表格 / 前兄弟
    const w = labelFromWrapper(el);
    if (w) cands.push({ text: w, w: 70 });
    const tb = labelFromTable(el);
    if (tb) cands.push({ text: tb, w: 65 });
    const ps = labelFromPrevSibling(el);
    if (ps) cands.push({ text: ps, w: 55 });

    // 5) placeholder / name / title / id
    const ph = el.getAttribute && el.getAttribute('placeholder');
    if (ph && !isSkipHint(ph)) cands.push({ text: ph, w: 40 });
    const name = el.getAttribute && el.getAttribute('name');
    if (name) cands.push({ text: name.replace(/[\[\]]/g, ''), w: 25 });
    const title = el.getAttribute && el.getAttribute('title');
    if (title) cands.push({ text: title, w: 20 });

    if (!cands.length) return { text: '', raw: '', source: 'none' };
    cands.sort((a, b) => b.w - a.w);
    return { text: cands[0].text, raw: cands[0].text, source: 'dom' };
  }

  /* --------------------------- 控件类型判定 --------------------------- */

  function detectKind(el) {
    const tag = el.tagName.toLowerCase();

    // 富文本
    if (el.isContentEditable) return 'richtext';
    if (el.matches('.ck-editor__editable,.cke_editable,.ql-editor,.ProseMirror,.tox-edit-area__iframe,[contenteditable]')) return 'richtext';
    if (el.querySelector && el.querySelector('.ck-editor__editable,.cke_editable,.ql-editor,.ProseMirror')) return 'richtext';

    if (tag === 'select') return 'select';
    if (tag === 'textarea') return 'textarea';

    if (tag === 'input') {
      const t = (el.type || 'text').toLowerCase();
      if (t === 'file') return 'skip';
      if (['submit', 'button', 'reset', 'image', 'hidden'].includes(t)) return 'skip';

      // 藏在自定义控件外壳里的展示用 input，本质是下拉/日期，不能当文本框写
      if (el.closest(SHELL_SEL)) {
        const dateShell = el.closest(DATE_SHELL_SEL);
        if (dateShell) return 'datepicker';
        const cascadeShell = el.closest('.ant-cascader,.el-cascader,.arco-cascader,.ivu-cascader,.el-tree-select');
        if (cascadeShell) return 'cascader';
        return 'custom-select';
      }

      if (t === 'radio') return 'radio';
      if (t === 'checkbox') return 'checkbox';
      if (t === 'date' || t === 'datetime-local') return 'date';
      if (t === 'month') return 'month';
      if (t === 'number') return 'number';
      return 'text';
    }

    // 自定义控件外壳
    if (el.matches('.ant-select,.el-select,.arco-select,.next-select,.ivu-select,.layui-form-select,.select2,.chosen-container,.MuiSelect-root,.v-select')) return 'custom-select';
    if (el.matches('.ant-cascader,.el-cascader,.arco-cascader,.ivu-cascader,.el-tree-select')) return 'cascader';
    if (el.matches('.ant-picker,.el-date-editor,.arco-picker,.next-date-picker,.ivu-date-picker,.layui-laydate')) return 'datepicker';
    if (el.getAttribute('role') === 'combobox' || el.getAttribute('role') === 'listbox') return 'custom-select';
    if (el.getAttribute('role') === 'radiogroup') return 'radio';

    return 'unknown';
  }

  /** 找出控件内部真正接收值的 input（自定义控件用） */
  function findInnerInput(el) {
    if (el.matches('input,textarea,select')) return el;
    const inner = el.querySelector('input:not([type="hidden"]):not([type="file"]), textarea');
    if (inner) return inner;
    const ce = el.querySelector('[contenteditable="true"]');
    return ce || el;
  }

  /** 读取 select / radio 组的候选项 */
  function readOptions(el, kind) {
    const opts = [];
    if (kind === 'select' || el.tagName === 'SELECT') {
      Array.from(el.querySelectorAll('option')).forEach((o) => {
        const v = (o.textContent || '').trim();
        if (v && !/^(请选择|please select|--|请选择\.\.\.)$/i.test(v)) opts.push(v);
      });
    } else if (kind === 'radio' || kind === 'checkbox') {
      const name = el.getAttribute('name');
      if (name) {
        document.querySelectorAll(`input[type="radio"][name="${CSS.escape(name)}"],input[type="checkbox"][name="${CSS.escape(name)}"]`).forEach((r) => {
          const lab = cleanText(
            (r.closest('label') || r.parentElement || {}).textContent || r.getAttribute('value') || ''
          );
          if (lab) opts.push(lab);
        });
      }
    } else if (kind === 'custom-select' || kind === 'cascader') {
      // 下拉未展开时读不到选项，先留空，填充时再动态读
    }
    return Array.from(new Set(opts));
  }

  /* ------------------------------ 主扫描 ------------------------------ */

  const OWN_ROOT_ID = 'raf-autofill-panel';

  function isOwn(el) {
    return !!(el.closest && el.closest(`#${OWN_ROOT_ID}, [data-raf-own]`));
  }

  function collect() {
    const raw = new Set();

    document.querySelectorAll(BASE_SELECTOR).forEach((el) => raw.add(el));
    document.querySelectorAll(WIDGET_SELECTOR).forEach((el) => {
      // 外壳里如果已有原生 input，优先用原生那个（更好填）
      const inner = el.querySelector('input:not([type="hidden"]):not([type="file"])');
      if (inner && !el.matches('.ck-editor__editable,.cke_editable,.ql-editor,.ProseMirror')) {
        raw.add(inner);
      } else {
        raw.add(el);
      }
    });

    const list = [];
    raw.forEach((el) => {
      if (isOwn(el)) return;
      const kind = detectKind(el);
      if (kind === 'skip') return;

      // 下拉/级联/日期控件：定位到外壳，点击展开更可靠，标签也更好取
      if (kind === 'custom-select' || kind === 'cascader' || kind === 'datepicker') {
        const shell = el.closest(SHELL_SEL);
        if (shell && !isOwn(shell)) el = shell;
      } else if (kind === 'richtext') {
        // 富文本要拿真正可编辑的那层，别把外壳（含工具栏）当内容区
        if (!el.isContentEditable) {
          const ce = el.querySelector('[contenteditable="true"],[contenteditable=""]');
          if (ce) el = ce;
        }
      }

      const target = findInnerInput(el);
      if (isOwn(target)) return;

      // 可见性：外壳或内部 input 任一可见即可
      const visible = isVisible(el) || isVisible(target) || (el.getBoundingClientRect().height > 0 && el.getBoundingClientRect().width > 0);
      if (!visible) return;

      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return;

      const ph = target.getAttribute && target.getAttribute('placeholder') || el.getAttribute && el.getAttribute('placeholder') || '';
      const nameAttr = target.getAttribute && target.getAttribute('name') || el.getAttribute && el.getAttribute('name') || '';
      if (isSkipHint(ph) || isSkipHint(nameAttr) || isSkipHint(el.getAttribute('id'))) return;
      if (isSearchBox(el, ph)) return;

      // 页头 / 导航栏里的控件（站点搜索框、语言切换等）不是简历表单字段。
      // 用语义标签判断，class 名各家写法太杂；<header> 里如果真包着表单则不排除。
      const banner = el.closest('nav, [role="navigation"], [role="banner"]');
      if (banner) return;
      const hdr = el.closest('header');
      if (hdr && !hdr.querySelector('form')) return;

      const label = extractLabel(el, kind);
      const section = sectionOf(el);

      list.push({
        el,
        target,
        kind,
        tag: el.tagName.toLowerCase(),
        inputType: (target.type || el.getAttribute('role') || '').toLowerCase(),
        name: nameAttr,
        id: target.id || el.id || '',
        placeholder: ph,
        label: label.text,
        labelSource: label.source,
        section,
        required: !!(el.getAttribute('required') || target.getAttribute('required') ||
          (el.className && /required|ant-form-item-required|is-required/.test(String(el.className)))),
        options: readOptions(el, kind),
        selector: cssPath(el),
        xpath: xpath(el),
        rect: { top: r.top + scrollY, left: r.left + scrollX, w: r.width, h: r.height },
      });
    });

    // 去嵌套：某个已收集控件被另一个已收集控件包住时，只留最内层那个
    const set = new Set(list.map((f) => f.el));
    let dedup = list.filter((f) => {
      let p = f.el.parentElement;
      while (p) {
        if (set.has(p)) return false; // 父级也是控件 → 丢弃外层
        p = p.parentElement;
      }
      return true;
    });

    // 去重：自定义控件的外壳与内部 input 会各自被收集一次，
    // 归一化后两者指向同一元素，这里按元素身份去重，只留第一个。
    const seenEl = new Set();
    dedup = dedup.filter((f) => {
      if (seenEl.has(f.el)) return false;
      seenEl.add(f.el);
      return true;
    });

    // radio/checkbox 同名归组（保留组代表，options 合并）
    const groups = new Map();
    const final = [];
    dedup.forEach((f) => {
      if ((f.kind === 'radio' || f.kind === 'checkbox') && f.name) {
        const key = `${f.kind}:${f.name}`;
        if (groups.has(key)) {
          const g = groups.get(key);
          readOptions(f.el, f.kind).forEach((o) => g.options.push(o));
          return;
        }
        f.options = Array.from(new Set(f.options));
        groups.set(key, f);
      }
      final.push(f);
    });

    // 按页面位置排序（人眼顺序）
    final.sort((a, b) => a.rect.top - b.rect.top || a.rect.left - b.rect.left);
    final.forEach((f, i) => (f.index = i));

    return final;
  }

  RAF.scanner = { collect, detectKind, extractLabel, sectionOf, findInnerInput };
})(typeof window !== 'undefined' ? window : self);
