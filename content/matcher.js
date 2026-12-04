/**
 * 本地语义匹配引擎
 *
 * 不调用任何 API：拿扫描到的字段标签/占位符/name，跟简历字段的同义词词典打分。
 * 绝大多数招聘表单靠这一层就能匹配完，零成本、零延迟。
 *
 * 打分 hierarchy（高 → 低）：
 *   标签完全相等 > 标签以同义词结尾("您的姓名") > 标签包含同义词 >
 *   同义词包含标签("联系电话号码") > placeholder > name
 * 再叠加：段落上下文加成、控件类型加成、跨模块惩罚。
 */
(function (global) {
  'use strict';
  const RAF = (global.RAF = global.RAF || {});
  const { norm, fmtDate, toNumber } = RAF.util;

  const MIN_SCORE = 45;

  /* 段落 → 模块 的线索词 */
  const SECTION_HINT = {
    personal: ['个人信息', '基本信息', '个人资料', '基本资料', '联系方式', '基础信息', '身份信息'],
    education: ['教育', '学历', '学校', '教育背景', '教育经历', '学业'],
    work: ['工作', '工作经历', '工作经验', '职业经历', '任职经历', 'employment'],
    internship: ['实习', '实习经历', '实习经验'],
    project: ['项目', '项目经历', '项目经验', '科研', '课题'],
    award: ['获奖', '奖励', '荣誉', '奖项', '奖学金'],
    certificate: ['证书', '资质', '认证', '执照'],
    language: ['语言', '外语', '英语', '语言能力'],
    skill: ['技能', '专长', '能力', '专业技术'],
    intention: ['求职意向', '意向', '期望', '应聘意向'],
    family: ['家庭', '家庭成员', '亲属', '社会关系'],
  };

  function sectionScore(sectionText, moduleKey) {
    const s = norm(sectionText);
    if (!s) return 0;
    const hits = SECTION_HINT[moduleKey] || [];
    for (const h of hits) {
      if (s.includes(norm(h))) return 18;
    }
    // 命中了别的模块 → 惩罚
    for (const [mk, words] of Object.entries(SECTION_HINT)) {
      if (mk === moduleKey) continue;
      for (const h of words) {
        if (norm(h).length >= 2 && s.includes(norm(h))) return -22;
      }
    }
    return 0;
  }

  function typeScore(fieldKind, itemType) {
    const k = fieldKind;
    const t = itemType;
    if (t === 'textarea' && (k === 'textarea' || k === 'richtext')) return 10;
    if (t === 'textarea' && k === 'text') return -4;
    if ((t === 'date' || t === 'month') && ['date', 'month', 'datepicker'].includes(k)) return 10;
    if ((t === 'date' || t === 'month') && k === 'text') return -2;
    if ((t === 'select' || t === 'radio') && ['select', 'custom-select', 'radio', 'cascader'].includes(k)) return 8;
    if ((t === 'select' || t === 'radio') && k === 'text') return -6;
    if (t === 'number' && k === 'number') return 8;
    if (t === 'text' && k === 'textarea') return 2; // 长文本也能塞单行
    return 0;
  }

  /** 反向包含允许的冗余量：短标签严格（2），长标签放宽（标签长度的 1/3） */
  function slack(len) {
    return Math.max(2, Math.floor(len / 3));
  }

  /** 单个 页面字段 × 单个简历字段 打分 */
  function scorePair(field, item) {
    const L = norm(field.label);
    const P = norm(field.placeholder);
    const N = norm(field.name);
    const ID = norm(field.id);

    let best = 0;
    let via = '';

    for (const raw of item.syn) {
      const s = norm(raw);
      if (!s) continue;
      let sc = 0;
      let how = '';

      if (L) {
        if (L === s) { sc = 100; how = 'label-exact'; }
        else if (L.length >= 2 && L.endsWith(s)) { sc = 88; how = 'label-suffix'; }
        else if (L.length >= 2 && L.startsWith(s) && s.length >= 2) { sc = 84; how = 'label-prefix'; }
        else if (L.includes(s) && s.length >= 2) { sc = 76; how = 'label-contains'; }
        else if (s.includes(L) && L.length >= 3 && s.length >= 3 && s.length - L.length <= slack(L.length)) {
          // 反向包含："联系电话号码" ⊃ "联系电话" 该认，
          // 但裸标签 "Date" 不该被 "graduationdate" 吃掉。
          // 允许的冗余量按标签长度缩放 —— 短标签严格，长标签宽松。
          sc = 64; how = 'label-contained';
        }
      }
      if (!sc && P) {
        if (P === s) { sc = 50; how = 'placeholder-exact'; }
        else if (P.includes(s) && s.length >= 2) { sc = 46; how = 'placeholder-contains'; }
        else if (s.includes(P) && P.length >= 2) { sc = 42; how = 'placeholder-contained'; }
      }
      if (!sc && N && s.length >= 2) {
        if (N === s) { sc = 40; how = 'name-exact'; }
        else if (N.includes(s)) { sc = 36; how = 'name-contains'; }
        else if (s.includes(N) && N.length >= 3) { sc = 32; how = 'name-contained'; }
      }
      if (!sc && ID && s.length >= 3 && ID.includes(s)) { sc = 28; how = 'id'; }

      if (sc > best) { best = sc; via = how; }
      if (best >= 100) break;
    }

    if (!best) return null;

    const sec = sectionScore(field.section, item.module);
    const typ = typeScore(field.kind, item.type);
    const total = best + sec + typ;
    if (total < MIN_SCORE) return null;

    return {
      score: total,
      base: best,
      via,
      sectionBonus: sec,
      typeBonus: typ,
    };
  }

  /**
   * 主匹配
   * @param {Array} fields   scanner.collect() 的结果
   * @param {Object} resume  简历数据
   * @returns {Array}  [{field, item, value, score, via, entryIndex}]
   */
  function match(fields, resume) {
    const items = RAF.SCHEMA.flatten(resume).map((it) => {
      const def = RAF.SCHEMA.FIELD_INDEX.get(`${it.module}.${it.fieldKey}`);
      return Object.assign({}, it, { syn: (def && def.field.syn) || [it.label] });
    });

    const cand = [];
    fields.forEach((f) => {
      items.forEach((it) => {
        const s = scorePair(f, it);
        if (s) cand.push({ field: f, item: it, ...s });
      });
    });

    cand.sort((a, b) => b.score - a.score);

    const usedField = new Set();  // 页面控件
    const usedItem = new Set();   // 简历字段路径
    const result = [];

    for (const c of cand) {
      if (usedField.has(c.field.index)) continue;
      if (usedItem.has(c.item.path)) continue;
      usedField.add(c.field.index);
      usedItem.add(c.item.path);
      result.push({
        field: c.field,
        item: c.item,
        value: formatValue(c.item, c.field),
        score: c.score,
        base: c.base,
        via: c.via,
        entryIndex: c.item.entryIndex,
        source: 'local',
      });
    }

    // 集合类模块的"条目对齐"：
    // 贪心匹配只保证了"一个控件配一个简历字段"，但配到哪一段经历是随机的。
    // 这里按页面文档顺序，把出现次序第 i 个控件对齐到简历数组的第 i 段。
    //   · 表单有 2 个"学校"、简历有 2 段教育 → 分别取 education[0] / education[1]
    //   · 表单有 2 个"学校"、简历只有 1 段 → 只填第一个，第二个留空（不重复灌同一段）
    const groups = new Map();
    result.forEach((r) => {
      const mod = RAF.SCHEMA.MODULE_INDEX.get(r.item.module);
      if (!mod || mod.mode !== 'collection') return;
      const key = `${r.item.module}.${r.item.fieldKey}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(r);
    });

    groups.forEach((rows, key) => {
      const dot = key.lastIndexOf('.');
      const modKey = key.slice(0, dot);
      const fieldKey = key.slice(dot + 1);
      const arr = Array.isArray(resume[modKey]) ? resume[modKey] : [];
      rows.sort((a, b) => a.field.index - b.field.index);
      rows.forEach((r, i) => {
        const entry = arr[i];
        if (!entry) { r.drop = true; return; }
        const val = String(entry[fieldKey] || '').trim();
        r.entryIndex = i;
        r.item = Object.assign({}, r.item, {
          entryIndex: i,
          path: `${modKey}[${i}].${fieldKey}`,
          value: val,
        });
        r.value = formatValue(r.item, r.field);
      });
    });

    const final = result.filter((r) => !r.drop && r.value !== '');
    final.sort((a, b) => a.field.index - b.field.index);
    return final;
  }

  /** 按目标控件类型格式化取值 */
  function formatValue(item, field) {
    let v = item.value;
    const k = field.kind;
    if (item.type === 'date' || item.type === 'month') {
      if (k === 'date') return fmtDate(v, 'ymd');
      if (k === 'month') return fmtDate(v, 'ym');
      if (k === 'datepicker' || k === 'custom-select') return fmtDate(v, 'auto');
      return fmtDate(v, 'auto');
    }
    if (item.type === 'number') return toNumber(v);
    if (k === 'number') return toNumber(v);
    return v;
  }

  /**
   * 给 AI 用的精简字段清单。
   * 只送控件结构（标签/占位符/name/段落/候选项），不送整页 HTML；
   * i 用控件在整页里的原始下标，这样返回的映射能直接对上号。
   */
  function buildAIPayload(fields, resume, unmatchedOnly) {
    const items = RAF.SCHEMA.flatten(resume);
    const list = fields
      .filter((f) => !unmatchedOnly || !f._matched)
      .map((f) => ({
        i: f.index,
        tag: f.kind,
        label: (f.label || '').slice(0, 40),
        ph: (f.placeholder || '').slice(0, 40),
        name: (f.name || '').slice(0, 40),
        section: (f.section || '').slice(0, 20),
        options: (f.options || []).slice(0, 12),
      }));
    const keys = items.map((it) => ({
      k: it.path,
      label: it.label,
      module: it.moduleLabel,
      value: String(it.value).slice(0, 60),
    }));
    return { fields: list, resumeKeys: keys };
  }

  /**
   * 把 AI 返回的映射 {"personal.name": 3} 合并进结果。
   * idx 是控件在整页里的原始下标（即 buildAIPayload 里回传的 i）。
   */
  function mergeAIMapping(mapping, fields, resume, existing) {
    const out = existing.slice();
    const usedField = new Set(out.map((r) => r.field.index));
    const byPath = new Map();
    RAF.SCHEMA.flatten(resume).forEach((it) => byPath.set(it.path, it));
    const byIndex = new Map(fields.map((f) => [f.index, f]));

    Object.entries(mapping || {}).forEach(([path, idx]) => {
      const f = byIndex.get(Number(idx));
      const it = byPath.get(path);
      if (!f || !it) return;
      if (usedField.has(f.index)) return;
      const def = RAF.SCHEMA.FIELD_INDEX.get(`${it.module}.${it.fieldKey}`);
      out.push({
        field: f,
        item: Object.assign({}, it, { syn: (def && def.field.syn) || [it.label] }),
        value: formatValue(it, f),
        score: 70,
        base: 70,
        via: 'ai',
        entryIndex: it.entryIndex,
        source: 'ai',
      });
      usedField.add(f.index);
      f._matched = true;
    });
    out.sort((a, b) => a.field.index - b.field.index);
    return out;
  }

  RAF.matcher = { match, scorePair, buildAIPayload, mergeAIMapping, formatValue, SECTION_HINT };
})(typeof window !== 'undefined' ? window : self);
