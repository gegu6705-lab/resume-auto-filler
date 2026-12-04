/**
 * 内容脚本主控
 *
 * 串联：扫描 → 匹配 → 填充 → 面板反馈
 * 同时响应 popup / 快捷键发来的指令。
 * AI 部分不在页面里直接请求（会有 CORS + 泄漏 Key 风险），统一交给 background 代跑。
 */
(function (global) {
  'use strict';
  const RAF = global.RAF;
  if (!RAF) return;

  let lastFields = [];
  let lastMatches = [];
  let settings = { autoScan: true, autoShowPanel: true, fillDelay: 120, aiEnabled: false };

  /* --------------------------- 设置 / 简历 --------------------------- */

  function loadAll() {
    return new Promise((resolve) => {
      chrome.storage.local.get(['raf_settings', 'raf_resume', 'raf_ai'], (d) => {
        settings = Object.assign(settings, d.raf_settings || {});
        resolve({
          settings,
          resume: d.raf_resume,
          ai: d.raf_ai || {},
        });
      });
    });
  }

  /* ------------------------------ 扫描 ------------------------------ */

  async function scan(opts = {}) {
    const { resume, ai } = await loadAll();
    lastFields = RAF.scanner.collect();

    if (!resume || !Object.keys(resume).length) {
      lastMatches = [];
      RAF.panel.update({ fields: lastFields, matches: [], results: [], message: '还没填简历数据，点「简历 / 设置」先录入。' });
      return { fields: lastFields.length, matches: 0, needResume: true };
    }

    lastMatches = RAF.matcher.match(lastFields, resume);
    lastFields.forEach((f) => (f._matched = false));
    lastMatches.forEach((m) => (m.field._matched = true));

    RAF.panel.update({
      fields: lastFields,
      matches: lastMatches,
      results: [],
      aiEnabled: !!(ai && ai.apiKey && ai.provider),
      message: null,
    });

    if (opts.show !== false) RAF.panel.show();
    return { fields: lastFields.length, matches: lastMatches.length };
  }

  /* ------------------------------ 填充 ------------------------------ */

  async function fill(opts = {}) {
    if (!lastMatches.length) await scan({ show: false });
    if (!lastMatches.length) return { filled: 0, total: 0 };

    RAF.filler.clearMarks();
    RAF.panel.update({ busy: true, results: [] });

    const results = await RAF.filler.fillAll(lastMatches, {
      delay: settings.fillDelay ?? 120,
      dryRun: !!opts.dryRun,
      onProgress: (row, done, total) => {
        RAF.panel.setProgress(done, total);
      },
    });

    RAF.panel.update({ busy: false, results });
    return {
      total: results.length,
      filled: results.filter((r) => r.status === 'filled').length,
      partial: results.filter((r) => r.status === 'partial').length,
      failed: results.filter((r) => ['error', 'empty'].includes(r.status)).length,
    };
  }

  /* --------------------------- AI 补匹配 --------------------------- */

  async function aiMatch() {
    if (!lastFields.length) await scan({ show: false });
    const unmatched = lastFields.filter((f) => !f._matched);
    if (!unmatched.length) {
      RAF.panel.update({ message: '本地已全部匹配上了，不需要 AI。' });
      return { added: 0 };
    }

    const { resume, ai } = await loadAll();
    if (!ai || !ai.apiKey || !ai.provider) {
      RAF.panel.update({ message: '未配置 AI：点「设置」填你自己的 API Key（无次数限制）。' });
      return { needKey: true };
    }

    const payload = RAF.matcher.buildAIPayload(unmatched, resume, true);
    // 只送结构，不送整页 HTML；值截断，避免把整份简历明文外发
    payload.resumeKeys = payload.resumeKeys.map((k) => ({ ...k, value: k.value.slice(0, 24) + (k.value.length > 24 ? '…' : '') }));

    RAF.panel.update({ busy: true, message: 'AI 正在分析 ' + unmatched.length + ' 个未匹配字段…' });

    const res = await new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: 'RAF_LLM_MATCH', payload, url: location.hostname }, resolve);
    });

    if (!res || !res.ok) {
      RAF.panel.update({ busy: false, message: 'AI 调用失败：' + ((res && res.error) || '未知错误') });
      return { error: res && res.error };
    }

    lastMatches = RAF.matcher.mergeAIMapping(res.mapping, lastFields, resume, lastMatches);
    lastFields.forEach((f) => (f._matched = false));
    lastMatches.forEach((m) => (m.field._matched = true));
    RAF.panel.update({ busy: false, matches: lastMatches, message: `AI 补上了 ${Object.keys(res.mapping || {}).length} 个字段，点「一键填写」写入。` });
    return { added: Object.keys(res.mapping || {}).length };
  }

  /* --------------------------- 消息路由 --------------------------- */

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    const t = msg && msg.type;
    if (t === 'RAF_SCAN') {
      scan({ show: msg.show !== false }).then(sendResponse);
      return true;
    }
    if (t === 'RAF_FILL') {
      fill(msg).then(sendResponse);
      return true;
    }
    if (t === 'RAF_AI_MATCH') {
      aiMatch().then(sendResponse);
      return true;
    }
    if (t === 'RAF_TOGGLE') {
      RAF.panel.toggle();
      sendResponse({ ok: true });
      return false;
    }
    if (t === 'RAF_STATUS') {
      sendResponse({
        fields: lastFields.length,
        matches: lastMatches.length,
        panel: RAF.panel.isVisible(),
      });
      return false;
    }
    return false;
  });

  /* ------------------------------ 启动 ------------------------------ */

  async function boot() {
    const { resume, ai } = await loadAll();
    RAF.panel.on('onScan', () => scan());
    RAF.panel.on('onFill', () => fill());
    RAF.panel.on('onAI', () => aiMatch());
    RAF.panel.on('onClear', () => { RAF.filler.clearMarks(); RAF.panel.update({ results: [] }); });
    RAF.panel.on('onOptions', () => chrome.runtime.sendMessage({ type: 'RAF_OPEN_OPTIONS' }));

    if (!settings.autoScan) return;

    // 表单可能是异步渲染的，多试几次
    let tries = 0;
    const timer = setInterval(async () => {
      tries++;
      const n = RAF.scanner.collect().length;
      if (n >= (settings.minFields ?? 3)) {
        clearInterval(timer);
        await scan({ show: false });
        if (settings.autoShowPanel && lastMatches.length > 0) RAF.panel.show();
        else if (settings.autoShowPanel && n >= 3 && !resume) {
          RAF.panel.update({ fields: RAF.scanner.collect(), matches: [], results: [], message: '检测到表单，但还没录入简历数据。' });
          RAF.panel.show();
        }
      } else if (tries >= 6) {
        clearInterval(timer);
      }
    }, 900);

    // SPA 路由切换后重新扫描
    let lastHref = location.href;
    setInterval(() => {
      if (location.href !== lastHref) {
        lastHref = location.href;
        if (RAF.panel.isVisible()) setTimeout(() => scan(), 1200);
      }
    }, 1500);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(typeof window !== 'undefined' ? window : self);
