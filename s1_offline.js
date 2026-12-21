/* Study 1 静态版离线状态机。
   拦截 /api/s1/*，用 localStorage 复刻服务端 s1_state / step / cell / ai / back 行为，
   使已验收的 s1.js 渲染逻辑无需改动即可在 GitHub Pages 上完整运行。
   页面文字全部来自 s1_config.js（研究者定稿文案），本文件不含任何实验文案。 */
(function () {
  'use strict';
  var CFG = window.S1_CONFIG;
  var FLOW = CFG.flow;
  var RAW = CFG.raw_columns;
  var KEY = 's1_offline_state_v1';
  var BLOCK_KEY = 's1_offline_blocks_v1';
  var nativeFetch = window.fetch ? window.fetch.bind(window) : null;

  function load() { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch (e) { return null; } }
  function save(p) { localStorage.setItem(KEY, JSON.stringify(p)); }
  function newPid() {
    var cs = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', s = 'PRE-';
    for (var i = 0; i < 8; i++) s += cs[Math.floor(Math.random() * cs.length)];
    return s;
  }
  function newP() {
    return {
      participant_id: newPid(), current_stage: FLOW[0], session_status: 'started',
      consent_status: null, CONDITION: null, answers: {}, clicks: {},
      ai_message_sent: 0, ai_reply_shown: 0, ai_reply_text: '',
      final_locked: 0, search_submitted: 0
    };
  }
  function assignCondition(p, force) {
    if (p.CONDITION) return;
    if (force != null && CFG.condition.levels[String(force)]) { p.CONDITION = String(force); return; }
    var blk = [];
    try { blk = JSON.parse(localStorage.getItem(BLOCK_KEY) || '[]'); } catch (e) { blk = []; }
    if (!blk.length) {
      var size = CFG.condition.block_size || 4, seq = [];
      for (var i = 0; i < size; i++) seq.push(i % 2 === 0 ? '0' : '1');
      for (var j = seq.length - 1; j > 0; j--) {
        var k = Math.floor(Math.random() * (j + 1)), t = seq[j]; seq[j] = seq[k]; seq[k] = t;
      }
      blk = seq;
    }
    p.CONDITION = blk.shift();
    localStorage.setItem(BLOCK_KEY, JSON.stringify(blk));
  }
  function state(p, resumed) {
    var answers = {};
    RAW.forEach(function (k) {
      if (k !== 'CONDITION' && p.answers[k] !== undefined && p.answers[k] !== null) answers[k] = p.answers[k];
    });
    var clicked = {};
    Object.keys(p.clicks).forEach(function (k) {
      if (p.clicks[k]) { var t = k.split('|'); clicked[k] = CFG.products[t[0]].params[t[1]]; }
    });
    return {
      ok: true, participant_id: p.participant_id, stage: p.current_stage, flow: FLOW,
      step_index: FLOW.indexOf(p.current_stage) + 1, step_total: FLOW.length, resumed: !!resumed,
      session_status: p.session_status, consent_status: p.consent_status,
      answers: answers, clicked_cells: clicked,
      ai_message_sent: !!p.ai_message_sent, ai_reply_shown: !!p.ai_reply_shown,
      ai_reply_text: p.ai_reply_text || '', final_locked: !!p.final_locked,
      search_submitted: !!p.search_submitted, config_version: CFG.version
    };
  }
  function bad(msg) { return { ok: false, error: msg }; }
  function body(opts) { try { return JSON.parse((opts && opts.body) || '{}'); } catch (e) { return {}; } }

  var INT_FIELDS = {
    importance: ['IMP1', 'IMP2', 'IMP3', 'IMP4'],
    cco_t0: ['CCO_T0_1', 'CCO_T0_2', 'CCO_T0_3'],
    cco_t1: ['CCO_T1_1', 'CCO_T1_2', 'CCO_T1_3'],
    cco_t2_des: ['CCO_T2_1', 'CCO_T2_2', 'CCO_T2_3', 'DES1', 'DES5', 'DES6'],
    trust_pas_freq: ['TRUST_AI', 'PAS1', 'PAS2', 'PAS3', 'AI_FREQ']
  };
  var ALREADY = {
    consent: 'consent_status', screening: 'HEADSET_EXP', importance: 'IMP1',
    initial_choice: 'CHOICE0', cco_t0: 'CCO_T0_1', cco_t1: 'CCO_T1_1',
    final_choice: 'CHOICE1', cco_t2_des: 'CCO_T2_1', trust_pas_freq: 'TRUST_AI',
    demographics: 'AGE'
  };
  function has(p, k) { return k === 'consent_status' ? p.consent_status === 'agreed' : p.answers[k] != null; }

  function configPayload() {
    var bars = {};
    CFG.models.forEach(function (m) {
      bars[m] = {};
      CFG.attributes.forEach(function (a) { bars[m][a.id] = CFG.products[m].scores[a.id]; });
    });
    return {
      ok: true, version: CFG.version, flow: CFG.flow, page_ids: CFG.page_ids,
      image: CFG.image, ai_name: CFG.ai_name, models: CFG.models,
      attributes: CFG.attributes.map(function (a) { return { id: a.id, label: a.label }; }),
      overview_bars: bars, pages: CFG.pages
    };
  }

  function handle(path, opts) {
    var b = body(opts);
    if (path === '/api/s1/config') return configPayload();
    if (path === '/api/s1/session/start') {
      var p = null, resume = false;
      if (b.resume_id && !b.new) { p = load(); resume = !!p; }
      if (!p) {
        p = newP();
        if (b.force_condition) assignCondition(p, b.force_condition);
        save(p);
      }
      return state(p, resume);
    }
    var p = load();
    if (!p) return bad('participant not found');
    if (p.session_status === 'screened_out') return bad('screened out');

    // ---- 阶段推进 ----
    if (path === '/api/s1/step') {
      var page = b.page, data = b.data || {};
      if (page !== p.current_stage) return bad('stage mismatch');
      if (ALREADY[page] && has(p, ALREADY[page])) { save(p); var s0 = state(p); s0.duplicate = true; return s0; }
      if (page === 'search' && p.search_submitted) { save(p); var s1 = state(p); s1.duplicate = true; return s1; }

      if (page === 'consent') {
        if (data.agree !== true) return bad('consent required');
        p.consent_status = 'agreed';
      } else if (page === 'screening') {
        var v = data.HEADSET_EXP;
        if (CFG.pages.screening.codes.indexOf(v) < 0) return bad('invalid HEADSET_EXP');
        p.answers.HEADSET_EXP = v;
        if (CFG.pages.screening.reject_on.indexOf(v) >= 0) {
          p.session_status = 'screened_out'; save(p);
          var so = state(p); so.screened_out = true; return so;
        }
      } else if (page === 'importance') {
        var vals = INT_FIELDS.importance.map(function (k) { return data[k]; });
        if (vals.some(function (x) { return typeof x !== 'number' || x !== Math.floor(x) || x < 0 || x > 100; }))
          return bad('IMP1-IMP4 must be integers in [0,100]');
        if (vals.every(function (x) { return x === 0; }) || vals.every(function (x) { return x === 100; }))
          return bad('all-zero / all-hundred not allowed');
        INT_FIELDS.importance.forEach(function (k) { p.answers[k] = data[k]; });
      } else if (INT_FIELDS[page]) {
        var lo = 1, hi = page === 'trust_pas_freq' ? 7 : 9;
        for (var i = 0; i < INT_FIELDS[page].length; i++) {
          var k = INT_FIELDS[page][i], x = data[k];
          var l = lo, h = hi;
          if (page === 'trust_pas_freq' && (k === 'TRUST_AI' || k === 'AI_FREQ')) h = 5;
          if (typeof x !== 'number' || x !== Math.floor(x) || x < l || x > h) return bad('invalid ' + k);
          p.answers[k] = x;
        }
      } else if (page === 'initial_choice') {
        if (CFG.models.indexOf(data.CHOICE0) < 0) return bad('invalid CHOICE0');
        p.answers.CHOICE0 = data.CHOICE0;
      } else if (page === 'search') {
        p.search_submitted = 1;
      } else if (page === 'final_choice') {
        if (CFG.models.indexOf(data.CHOICE1) < 0) return bad('invalid CHOICE1');
        if (p.final_locked) return bad('final choice locked');
        p.answers.CHOICE1 = data.CHOICE1;
        p.answers.SWITCH = data.CHOICE1 !== p.answers.CHOICE0 ? 1 : 0;
        p.final_locked = 1;
      } else if (page === 'demographics') {
        var age = data.AGE, gd = CFG.pages.demographics.questions;
        if (typeof age !== 'number' || age !== Math.floor(age) || age < 1 || age > 120) return bad('AGE must be an integer');
        if (gd[1].codes.indexOf(data.GENDER) < 0 || gd[2].codes.indexOf(data.EDU) < 0) return bad('invalid GENDER/EDU');
        p.answers.AGE = age; p.answers.GENDER = data.GENDER; p.answers.EDU = data.EDU;
      }
      // 随机分组严格发生在初始决策信心测量（cco_t0）之后
      if (page === 'cco_t0') assignCondition(p);
      var idx = FLOW.indexOf(page);
      var nxt = FLOW[idx + 1] || 'complete';
      p.current_stage = nxt;
      if (nxt === 'complete') p.session_status = 'completed';
      save(p);
      return state(p);
    }

    // ---- 4x4 单元格 ----
    if (path === '/api/s1/cell') {
      if (p.current_stage !== 'search' || p.search_submitted) return bad('search finished');
      var m = b.model, a = b.attr;
      if (CFG.models.indexOf(m) < 0 || !CFG.attributes.some(function (x) { return x.id === a; })) return bad('invalid cell');
      p.clicks[m + '|' + a] = 1;
      save(p);
      var sc = state(p); sc.var = m + '|' + a; sc.value = CFG.products[m].params[a];
      return sc;
    }

    // ---- AI 固定回复 ----
    if (path === '/api/s1/ai/send') {
      if (p.current_stage !== 'ai_chat') return bad('stage mismatch');
      if (!p.CONDITION || !p.answers.CHOICE0) return bad('condition / initial choice required');
      var dup = !!p.ai_message_sent;
      p.ai_message_sent = 1; save(p);
      var ss = state(p); ss.thinking_ms = CFG.pages.ai_chat.thinking_ms; ss.duplicate_send = dup;
      return ss;
    }
    if (path === '/api/s1/ai/reply') {
      if (p.current_stage !== 'ai_chat') return bad('stage mismatch');
      if (!p.ai_message_sent) return bad('user message not sent');
      if (!p.ai_reply_shown) {
        p.ai_reply_shown = 1;
        p.ai_reply_text = CFG.pages.ai_chat.replies[String(p.CONDITION)][p.answers.CHOICE0];
      }
      save(p);
      return state(p);
    }
    if (path === '/api/s1/ai/continue') {
      if (p.current_stage !== 'ai_chat' || !p.ai_reply_shown) return bad('AI reply not shown');
      p.current_stage = 'cco_t1'; save(p);
      return state(p);
    }

    // ---- 最终选择前返回搜索页 ----
    if (path === '/api/s1/back') {
      if (p.current_stage !== 'final_choice' || p.final_locked) return bad('back not allowed');
      p.current_stage = 'search'; p.search_submitted = 0; save(p);
      return state(p);
    }
    return bad('not found');
  }

  window.fetch = function (path, opts) {
    if (typeof path === 'string' && path.indexOf('/api/s1/') === 0) {
      var d = handle(path, opts);
      return Promise.resolve({ ok: true, status: 200, json: function () { return Promise.resolve(d); } });
    }
    if (nativeFetch) return nativeFetch(path, opts);
    return Promise.reject(new Error('fetch unavailable'));
  };
})();
