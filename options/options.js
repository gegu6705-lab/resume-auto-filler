/**
 * 设置页：简历数据编辑 + AI 配置
 * 数据全部落在 chrome.storage.local，改完即存。
 */
const $ = (id) => document.getElementById(id);
const RAF = window.RAF;

let resume = null;
let currentModule = 'personal';
let saveTimer = null;

/* ------------------------------ 初始化 ------------------------------ */

function normalizeResume(data) {
  const out = RAF.SCHEMA.emptyResume();
  if (!data) return out;
  RAF.SCHEMA.MODULES.forEach((m) => {
    const src = data[m.key];
    if (m.mode === 'collection') {
      const arr = Array.isArray(src) ? src : src ? [src] : [];
      out[m.key] = arr.length
        ? arr.map((e) => {
            const o = RAF.SCHEMA.emptyEntry(m);
            m.fields.forEach((f) => { if (e && e[f.key] != null) o[f.key] = String(e[f.key]); });
            return o;
          })
        : [RAF.SCHEMA.emptyEntry(m)];
    } else {
      const o = RAF.SCHEMA.emptyEntry(m);
      const s = src && !Array.isArray(src) ? src : {};
      m.fields.forEach((f) => { if (s[f.key] != null) o[f.key] = String(s[f.key]); });
      out[m.key] = o;
    }
  });
  return out;
}

function flashSaved() {
  const s = $('saved');
  s.classList.add('on');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => s.classList.remove('on'), 1200);
}

function save() {
  chrome.storage.local.set({ raf_resume: resume }, flashSaved);
}

/* ------------------------------ 模块列表 ------------------------------ */

function renderModList() {
  const box = $('modlist');
  box.innerHTML = '';
  RAF.SCHEMA.MODULES.forEach((m) => {
    const b = document.createElement('button');
    const n = m.mode === 'collection' ? resume[m.key].length : 1;
    b.textContent = `${m.label}${m.mode === 'collection' ? ` (${n})` : ''}`;
    b.className = m.key === currentModule ? 'active' : '';
    b.onclick = () => { currentModule = m.key; renderModList(); renderModBody(); };
    box.appendChild(b);
  });
}

/* ------------------------------ 字段编辑 ------------------------------ */

function renderModBody() {
  const mod = RAF.SCHEMA.MODULE_INDEX.get(currentModule);
  const box = $('modbody');
  box.innerHTML = '';

  if (mod.mode === 'collection') {
    resume[mod.key].forEach((entry, i) => box.appendChild(renderEntryCard(mod, entry, i)));
    const add = document.createElement('button');
    add.className = 'add';
    add.textContent = '+ 添加一段' + mod.label;
    add.onclick = () => {
      resume[mod.key].push(RAF.SCHEMA.emptyEntry(mod));
      save();
      renderModList();
      renderModBody();
    };
    box.appendChild(add);
  } else {
    box.appendChild(renderEntryCard(mod, resume[mod.key], 0, true));
  }
}

function renderEntryCard(mod, entry, idx, hideHeader) {
  const card = document.createElement('div');
  card.className = 'card';

  if (!hideHeader) {
    const head = document.createElement('div');
    head.className = 'card-head';
    const h = document.createElement('h3');
    h.textContent = `${mod.label} #${idx + 1}`;
    const del = document.createElement('button');
    del.className = 'del';
    del.textContent = '删除';
    del.onclick = () => {
      if (resume[mod.key].length <= 1) {
        resume[mod.key] = [RAF.SCHEMA.emptyEntry(mod)];
      } else {
        resume[mod.key].splice(idx, 1);
      }
      save();
      renderModList();
      renderModBody();
    };
    head.appendChild(h);
    head.appendChild(del);
    card.appendChild(head);
  }

  const grid = document.createElement('div');
  grid.className = 'grid';

  mod.fields.forEach((f) => {
    const wrap = document.createElement('div');
    wrap.className = 'f' + (f.type === 'textarea' ? ' wide' : '');

    const lab = document.createElement('label');
    lab.textContent = f.label;
    wrap.appendChild(lab);

    let input;
    if (f.type === 'textarea') {
      input = document.createElement('textarea');
    } else if (f.type === 'select' || f.type === 'radio') {
      input = document.createElement(f.type === 'radio' ? 'input' : 'select');
      if (f.type === 'select') {
        const ph = document.createElement('option');
        ph.value = '';
        ph.textContent = '（请选择）';
        input.appendChild(ph);
        (f.options || []).forEach((o) => {
          const op = document.createElement('option');
          op.value = o;
          op.textContent = o;
          input.appendChild(op);
        });
      } else {
        input.type = 'text';
      }
    } else {
      input = document.createElement('input');
      input.type = 'text';
    }

    input.value = entry[f.key] || '';
    if (f.type === 'radio' && f.options) input.placeholder = f.options.join(' / ');
    else if (f.type === 'date') input.placeholder = '如 2001-09-01';
    else if (f.type === 'month') input.placeholder = '如 2020-09';

    input.addEventListener('input', () => {
      entry[f.key] = input.value;
      save();
    });
    input.addEventListener('change', () => {
      entry[f.key] = input.value;
      save();
    });

    wrap.appendChild(input);

    if (f.type === 'date' || f.type === 'month') {
      const hint = document.createElement('div');
      hint.className = 'hint';
      hint.textContent = f.type === 'month' ? '年月格式，如 2020-09' : '日期格式，如 2001-09-01';
      wrap.appendChild(hint);
    }
    grid.appendChild(wrap);
  });

  card.appendChild(grid);
  return card;
}

/* ------------------------------ 导入导出 ------------------------------ */

$('btn-export').onclick = () => {
  const blob = new Blob(
    [JSON.stringify({ _app: 'resume-auto-filler', _version: 1, exportedAt: new Date().toISOString(), resume }, null, 2)],
    { type: 'application/json' }
  );
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `简历数据备份-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
};

$('btn-import').onclick = () => {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = '.json,application/json';
  inp.onchange = async () => {
    const file = inp.files && inp.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      const src = data.resume || data;
      resume = normalizeResume(src);
      save();
      renderModList();
      renderModBody();
      alert('导入成功');
    } catch (e) {
      alert('导入失败：' + e.message);
    }
  };
  inp.click();
};

/* --------------------------- 粘贴简历解析 --------------------------- */

$('btn-parse').onclick = () => {
  const ai = $('ai-provider').value;
  if (!ai) {
    alert('先在「AI 设置」里选择服务商并填好 API Key');
    switchTab('ai');
    return;
  }
  $('parse-modal').classList.remove('hidden');
};

$('parse-cancel').onclick = () => $('parse-modal').classList.add('hidden');

$('parse-run').onclick = async () => {
  const text = $('parse-text').value.trim();
  if (!text) return alert('先粘贴简历原文');
  const st = $('parse-status');
  st.className = 'result';
  st.textContent = '识别中…';
  st.classList.remove('hidden');

  const res = await new Promise((r) =>
    chrome.runtime.sendMessage({ type: 'RAF_PARSE_RESUME', payload: { text } }, r)
  );
  if (!res || !res.ok) {
    st.className = 'result err';
    st.textContent = '失败：' + (res && res.error);
    return;
  }
  resume = normalizeResume(res.data);
  save();
  renderModList();
  renderModBody();
  st.className = 'result ok';
  st.textContent = '识别完成，已覆盖当前数据。请逐项核对。';
  setTimeout(() => $('parse-modal').classList.add('hidden'), 1200);
};

/* ------------------------------ AI 设置 ------------------------------ */

function renderProviders() {
  const sel = $('ai-provider');
  sel.innerHTML = '';
  const ph = document.createElement('option');
  ph.value = '';
  ph.textContent = '（不启用 AI，只用本地匹配）';
  sel.appendChild(ph);

  Object.values(RAF.llm.PROVIDERS).forEach((p) => {
    const o = document.createElement('option');
    o.value = p.id;
    o.textContent = p.name;
    sel.appendChild(o);
  });

  // 用户手动切换服务商：把地址/模型带成该家的默认值
  sel.onchange = () => {
    const p = RAF.llm.PROVIDERS[sel.value];
    applyProvider(p, true);
  };
}

/** 把某家服务商的说明、备选模型列表填到界面上 */
function applyProvider(p, fillDefaults) {
  $('ai-note').textContent = p
    ? p.note
    : '不填 AI 也能用：本地同义词匹配覆盖绝大多数常见招聘表单，零成本零延迟。';
  const dl = $('ai-models');
  dl.innerHTML = '';
  if (!p) return;
  (p.models || []).forEach((m) => {
    const o = document.createElement('option');
    o.value = m;
    dl.appendChild(o);
  });
  if (fillDefaults) {
    $('ai-base').value = p.baseURL || '';
    $('ai-model').value = p.defaultModel || '';
  }
}

function loadAI() {
  chrome.storage.local.get(['raf_ai', 'raf_stats'], (d) => {
    const a = d.raf_ai || {};
    const p = RAF.llm.PROVIDERS[a.provider] || null;

    $('ai-provider').value = a.provider || '';
    applyProvider(p, false);                       // 只填说明和候选模型，不覆盖已存配置
    $('ai-base').value = a.baseURL || (p ? p.baseURL : '');
    $('ai-model').value = a.model || (p ? p.defaultModel : '');
    $('ai-key').value = a.apiKey || '';

    const s = d.raf_stats || {};
    $('st-match').textContent = s.match || 0;
    $('st-compose').textContent = s.compose || 0;
    $('st-parse').textContent = s.parse || 0;
    $('st-total').textContent = (s.match || 0) + (s.compose || 0) + (s.parse || 0);
  });
}

$('btn-save-ai').onclick = () => {
  const cfg = {
    provider: $('ai-provider').value,
    baseURL: $('ai-base').value.trim(),
    model: $('ai-model').value.trim(),
    apiKey: $('ai-key').value.trim(),
  };
  chrome.storage.local.set({ raf_ai: cfg }, () => {
    const r = $('ai-result');
    r.className = 'result ok';
    r.textContent = '已保存到本机。';
    r.classList.remove('hidden');
  });
};

$('btn-test').onclick = async () => {
  const cfg = {
    provider: $('ai-provider').value,
    adapter: (RAF.llm.PROVIDERS[$('ai-provider').value] || {}).adapter,
    baseURL: $('ai-base').value.trim(),
    model: $('ai-model').value.trim(),
    apiKey: $('ai-key').value.trim(),
  };
  const r = $('ai-result');
  r.className = 'result';
  r.textContent = '测试中…';
  r.classList.remove('hidden');

  const res = await new Promise((cb) => chrome.runtime.sendMessage({ type: 'RAF_TEST_AI', cfg }, cb));
  if (res && res.ok) {
    r.className = 'result ok';
    r.textContent = '连通正常，模型回复：' + (res.text || '(空)');
  } else {
    r.className = 'result err';
    r.textContent = '失败：' + (res && res.error);
  }
};

/* ------------------------------ Tab ------------------------------ */

function switchTab(name) {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
  document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.id === 'tab-' + name));
}
document.querySelectorAll('.tab').forEach((t) => (t.onclick = () => switchTab(t.dataset.tab)));

/* ------------------------------ 启动 ------------------------------ */

chrome.storage.local.get(['raf_resume'], (d) => {
  resume = normalizeResume(d.raf_resume);
  renderProviders();
  loadAI();
  renderModList();
  renderModBody();
});
