/* 实验一（Study 1）参与者前端：15 页固定流程状态机。
   所有可见文字均取自 /api/s1/config（研究者定稿文案），前端不硬编码任何实验文本。 */
(function () {
  'use strict';
  var S = { cfg: null, st: null, pid: null, preview: false, token: '', cond: null };
  var app = document.getElementById('app');
  var q = new URLSearchParams(location.search);

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function headers() {
    var h = { 'Content-Type': 'application/json' };
    if (S.preview) { h['X-Preview-Mode'] = '1'; h['X-Preview-Token'] = S.token; }
    return h;
  }
  async function req(path, opts) {
    opts = opts || {};
    opts.headers = Object.assign(headers(), opts.headers || {});
    var r = await fetch(path, opts);
    var d = await r.json();
    if (!d.ok) throw new Error(d.error || 'request failed');
    return d;
  }
  function post(path, body) { return req(path, { method: 'POST', body: JSON.stringify(body || {}) }); }
  function get(path) { return req(path); }
  function P(name) { return S.cfg.pages[name]; }
  function card(inner) { return '<div class="card">' + inner + '</div>'; }
  function h1(s) { return '<h1>' + esc(s) + '</h1>'; }
  function paras(x) {
    var a = Array.isArray(x) ? x : [x];
    return a.map(function (v) { return '<p class="body-text">' + esc(v) + '</p>'; }).join('');
  }
  function actions(o) {
    var back = o.back ? '<button class="btn" id="back">' + esc(o.back) + '</button>' : '';
    return '<div class="actions">' + back + '<button class="btn btn-primary" id="go"' +
      (o.disabled ? ' disabled' : '') + '>' + esc(o.next) + '</button></div>';
  }
  async function doStep(page, data, btn) {
    if (btn) btn.disabled = true;
    try { S.st = await post('/api/s1/step', { participant_id: S.pid, page: page, data: data }); render(); }
    catch (e) { if (btn) btn.disabled = false; }
  }
  function bindRadio(cb) {
    app.querySelectorAll('#opts .optline').forEach(function (l) {
      l.querySelector('input').onchange = function () {
        app.querySelectorAll('#opts .optline').forEach(function (x) { x.classList.remove('selected'); });
        l.classList.add('selected');
        if (cb) cb(l.dataset.val);
      };
    });
  }
  function selected() { var e = app.querySelector('#opts input:checked'); return e ? e.value : null; }
  function bindLikert(cb) {
    app.querySelectorAll('.likert input').forEach(function (r) { r.onchange = function () { if (cb) cb(); }; });
  }
  function collectLikert(items, prefix, saveAs) {
    var d = {};
    for (var i = 0; i < items.length; i++) {
      var e = app.querySelector('input[name="' + prefix + '_' + i + '"]:checked');
      if (!e) return null;
      d[saveAs[i]] = Number(e.value);
    }
    return d;
  }
  function likertBlock(items, prefix, points) {
    return items.map(function (it, i) {
      var cells = [];
      for (var v = 1; v <= points; v++) {
        cells.push('<label><input type="radio" name="' + prefix + '_' + i + '" value="' + v +
          '"><span>' + v + '</span></label>');
      }
      return '<div class="scale-block"><div class="scale-q">' + esc(it.text) + '</div>' +
        '<div class="likert" style="grid-template-columns:repeat(' + points + ',1fr)">' +
        cells.join('') + '</div></div>';
    }).join('');
  }

  // ------------------------------------------------------------ Page 0 知情同意
  function renderConsent() {
    var p = P('consent');
    app.innerHTML = card(h1(p.title) + paras(p.body) +
      '<label class="checkline" id="agree-line"><input type="checkbox" id="agree"><span>' +
      esc(p.agree) + '</span></label>' + actions({ next: p.button, disabled: true }));
    $('agree').onchange = function () {
      $('go').disabled = !this.checked;
      $('agree-line').classList.toggle('selected', this.checked);
    };
    $('go').onclick = function () { doStep('consent', { agree: true }, this); };
  }

  // ------------------------------------------------------------ Page 1 样本筛选
  function renderScreening() {
    var p = P('screening');
    if (S.st.session_status === 'screened_out') {
      app.innerHTML = card('<div class="center-text">' + paras(p.reject_text) + '</div>');
      return;
    }
    var opts = p.options.map(function (o, i) {
      return '<label class="optline" data-val="' + esc(p.codes[i]) + '"><input type="radio" name="headset" value="' +
        esc(p.codes[i]) + '"><span>' + esc(o) + '</span></label>';
    }).join('');
    app.innerHTML = card('<div class="q-label">' + esc(p.question_label) + '</div>' +
      '<p class="q-text">' + esc(p.question) + '</p><div class="radio-list" id="opts">' + opts + '</div>' +
      actions({ next: p.button, disabled: true }));
    bindRadio(function () { $('go').disabled = false; });
    $('go').onclick = function () { doStep('screening', { HEADSET_EXP: selected() }, this); };
  }

  // ------------------------------------------------------------ Page 2 实验情境（10 秒）
  function renderScenario() {
    var p = P('scenario');
    var n = parseInt(p.dwell_seconds, 10) || 10;
    app.innerHTML = card(paras(p.body) + '<div class="countdown" id="cd">' + n + '</div>' +
      actions({ next: p.button, disabled: true }));
    var left = n;
    var timer = setInterval(function () {
      left--;
      if ($('cd')) $('cd').textContent = left;
      if (left <= 0) { clearInterval(timer); if ($('go')) $('go').disabled = false; }
    }, 1000);
    $('go').onclick = function () { doStep('scenario', {}, this); };
  }

  // ------------------------------------------------------------ Page 3 四项独立滑条
  function renderImportance() {
    var p = P('importance');
    var rows = p.items.map(function (it, i) {
      return '<div class="slider-box"><div class="slider-name">' + esc(it.label) + '</div>' +
        '<div class="slider-q">' + esc(it.question) + '</div><div class="slider-line">' +
        '<input type="range" min="' + p.slider.min + '" max="' + p.slider.max + '" step="' + p.slider.step +
        '" value="' + p.slider.initial + '" id="sl-' + i + '">' +
        '<span class="slider-val" id="sv-' + i + '">' + p.slider.initial + '</span></div></div>';
    }).join('');
    app.innerHTML = card(h1(p.title) + paras(p.body) +
      '<p class="body-text">' + esc(p.scale_intro) + '</p>' +
      '<div class="anchors"><span>' + esc(p.anchors[0]) + '</span><span>' + esc(p.anchors[1]) + '</span></div>' +
      rows + actions({ next: p.button, disabled: true }));
    var touched = p.items.map(function () { return false; });
    function sync() {
      var vals = p.items.map(function (_, i) { return Number($('sl-' + i).value); });
      var bad = vals.every(function (v) { return v === 0; }) || vals.every(function (v) { return v === 100; });
      $('go').disabled = !(touched.every(Boolean) && !bad);
    }
    p.items.forEach(function (_, i) {
      $('sl-' + i).addEventListener('input', function () {
        touched[i] = true; $('sv-' + i).textContent = this.value; sync();
      });
    });
    $('go').onclick = function () {
      var d = {}; p.items.forEach(function (it, i) { d[it.code] = Number($('sl-' + i).value); });
      doStep('importance', d, this);
    };
  }

  // ------------------------------------------------------------ Page 4 概略信息（只显示进度条）
  function renderOverview() {
    var p = P('overview'), bars = S.cfg.overview_bars;
    var cards = S.cfg.models.map(function (m) {
      var brs = S.cfg.attributes.map(function (a) {
        return '<div class="bar-row"><div class="bar-label">' + esc(a.label) + '</div>' +
          '<div class="bar-track"><div class="bar-fill" style="width:' + bars[m][a.id] + '%"></div></div></div>';
      }).join('');
      return '<div class="product-card"><img class="product-img" src="' + esc(S.cfg.image) +
        '" alt=""><div class="product-name">' + esc(m) + '</div>' + brs + '</div>';
    }).join('');
    app.innerHTML = card(h1(p.title) + paras(p.body) +
      '<div class="product-grid">' + cards + '</div>' + actions({ next: p.button }));
    $('go').onclick = function () { doStep('overview', {}, this); };
  }

  // ------------------------------------------------------------ Page 5 / Page 10 产品选择
  function renderChoice(page) {
    var p = P(page);
    var opts = p.options.map(function (o) {
      return '<label class="optline" data-val="' + esc(o) + '"><input type="radio" name="choice" value="' +
        esc(o) + '"><span>' + esc(o) + '</span></label>';
    }).join('');
    var key = page === 'initial_choice' ? 'CHOICE0' : 'CHOICE1';
    app.innerHTML = card(paras(p.body) +
      (p.prompt ? '<p class="body-text">' + esc(p.prompt) + '</p>' : '') +
      '<div class="radio-list" id="opts">' + opts + '</div>' +
      actions({ back: page === 'final_choice' ? p.back : null, next: p.button, disabled: true }));
    bindRadio(function () { $('go').disabled = false; });
    if ($('back')) $('back').onclick = function () {
      var b = this; b.disabled = true;
      post('/api/s1/back', { participant_id: S.pid }).then(function (r) { S.st = r; render(); })
        .catch(function () { b.disabled = false; });
    };
    $('go').onclick = function () { var d = {}; d[key] = selected(); doStep(page, d, this); };
  }

  // ------------------------------------------------------------ T0 / T1 决策信心
  function renderCCO(stage) {
    var p = P(stage);
    app.innerHTML = card('<p class="body-text">' + esc(p.stem) + '</p>' +
      '<p class="scale-intro">' + esc(p.scale_intro) + '</p>' +
      likertBlock(p.items, stage, p.points) + actions({ next: p.button, disabled: true }));
    bindLikert(function () { $('go').disabled = !collectLikert(p.items, stage, p.save_as); });
    $('go').onclick = function () { doStep(stage, collectLikert(p.items, stage, p.save_as), this); };
  }

  // ------------------------------------------------------------ Page 7 AI 对话
  function renderAI() {
    var p = P('ai_chat');
    var userMsg = p.user_message_template.replace('【X】', S.st.answers.CHOICE0);
    function msg(side, name, inner) {
      return '<div class="chat-msg ' + side + '">' +
        (side === 'ai' ? '<img class="chat-avatar" src="ai_avatar.svg" alt="">' : '') +
        '<div class="chat-body"><div class="chat-name">' + esc(name) + '</div>' + inner + '</div></div>';
    }
    function draw() {
      var sent = S.st.ai_message_sent, shown = S.st.ai_reply_shown;
      var html = '<div class="chat-window">';
      html += msg('ai', p.ai_label, '<div class="bubble">' + esc(p.opening) + '</div>');
      if (sent) html += msg('user', '', '<div class="bubble">' + esc(userMsg) + '</div>');
      if (sent && !shown) {
        html += msg('ai', p.ai_label, '<div class="bubble"><div class="thinking"><span class="dots">' +
          '<i></i><i></i><i></i></span>' + esc(p.thinking_text) + '</div></div>');
      }
      if (shown) html += msg('ai', p.ai_label, '<div class="bubble">' + esc(S.st.ai_reply_text) + '</div>');
      html += '</div>';
      if (!sent) {
        html += '<div class="chat-compose"><div class="compose-text">' + esc(userMsg) + '</div>' +
          '<button class="btn btn-primary" id="send">' + esc(p.send) + '</button></div>';
      }
      if (shown) html += actions({ next: p.button });
      app.innerHTML = card(html);
      if ($('send')) $('send').onclick = send;
      if ($('go')) $('go').onclick = goNext;
    }
    async function send() {
      var b = $('send'); if (b) b.disabled = true;
      try {
        S.st = await post('/api/s1/ai/send', { participant_id: S.pid });
        draw();
        setTimeout(async function () {
          try { S.st = await post('/api/s1/ai/reply', { participant_id: S.pid }); draw(); }
          catch (e) { /* 网络恢复后可再次进入页面继续 */ }
        }, parseInt(p.thinking_ms, 10) || 3000);
      } catch (e) { if (b) b.disabled = false; }
    }
    async function goNext() {
      var b = $('go'); if (b) b.disabled = true;
      try { S.st = await post('/api/s1/ai/continue', { participant_id: S.pid }); render(); }
      catch (e) { if (b) b.disabled = false; }
    }
    // 已点击发送但页面意外刷新：直接恢复对应固定回复，不重复发送用户消息
    if (S.st.ai_message_sent && !S.st.ai_reply_shown) {
      post('/api/s1/ai/reply', { participant_id: S.pid }).then(function (r) { S.st = r; draw(); })
        .catch(function () { });
    }
    draw();
  }

  // ------------------------------------------------------------ Page 9 4x4 参数矩阵
  function renderSearch() {
    var p = P('search');
    var expl = '<div class="attr-explain">' + p.attribute_explanations.map(function (x) {
      return '<div>' + esc(x) + '</div>';
    }).join('') + '</div>';
    var head = '<tr>' + p.table_head.map(function (x) { return '<th>' + esc(x) + '</th>'; }).join('') + '</tr>';
    var rows = S.cfg.models.map(function (m) {
      var tds = S.cfg.attributes.map(function (a) {
        var val = S.st.clicked_cells[m + '|' + a.id];
        return '<td>' + (val ? '<span class="cell-value">' + esc(val) + '</span>' :
          '<button class="cell-btn" data-model="' + esc(m) + '" data-attr="' + esc(a.id) + '">' +
          esc(p.cell_placeholder) + '</button>') + '</td>';
      }).join('');
      return '<tr><td class="rowhead">' + esc(m) + '</td>' + tds + '</tr>';
    }).join('');
    app.innerHTML = card(h1(p.title) + paras(p.body) + expl +
      '<div class="matrix-wrap"><table class="matrix"><thead>' + head + '</thead><tbody>' + rows +
      '</tbody></table></div>' + actions({ next: p.button }));
    app.querySelectorAll('.cell-btn').forEach(function (btn) {
      btn.onclick = async function () {
        btn.disabled = true;
        try {
          var r = await post('/api/s1/cell', {
            participant_id: S.pid, model: btn.dataset.model, attr: btn.dataset.attr
          });
          S.st = r;
          btn.parentNode.innerHTML = '<span class="cell-value">' + esc(r.value) + '</span>';
        } catch (e) { btn.disabled = false; }
      };
    });
    $('go').onclick = function () { doStep('search', {}, this); };
  }

  // ------------------------------------------------------------ Page 11 最终信心 + 满意度
  function renderCCO2DES() {
    var p = P('cco_t2_des');
    app.innerHTML = card(
      '<h2>' + esc(p.block_a.title) + '</h2><p class="body-text">' + esc(p.block_a.stem) + '</p>' +
      '<p class="scale-intro">' + esc(p.block_a.scale_intro) + '</p>' +
      likertBlock(p.block_a.items, 'a', p.block_a.points) +
      '<div class="divider"></div>' +
      '<h2>' + esc(p.block_b.title) + '</h2><p class="body-text">' + esc(p.block_b.stem) + '</p>' +
      '<p class="scale-intro">' + esc(p.block_b.scale_intro) + '</p>' +
      likertBlock(p.block_b.items, 'b', p.block_b.points) +
      actions({ next: p.button, disabled: true }));
    function collect() {
      var a = collectLikert(p.block_a.items, 'a', p.block_a.save_as);
      var b = collectLikert(p.block_b.items, 'b', p.block_b.save_as);
      return a && b ? Object.assign(a, b) : null;
    }
    bindLikert(function () { $('go').disabled = !collect(); });
    $('go').onclick = function () { doStep('cco_t2_des', collect(), this); };
  }

  // ------------------------------------------------------------ Page 12 信任 / PAS / AI 频率
  function renderTrustPasFreq() {
    var p = P('trust_pas_freq'), A = p.block_a, B = p.block_b, C = p.block_c;
    var aOpts = A.anchors.map(function (o, i) {
      return '<label class="optline" data-val="' + (i + 1) + '"><input type="radio" name="trust" value="' +
        (i + 1) + '"><span>' + esc(o) + '</span></label>';
    }).join('');
    var cOpts = C.options.map(function (o, i) {
      return '<label class="optline" data-val="' + esc(C.codes[i]) + '"><input type="radio" name="freq" value="' +
        esc(C.codes[i]) + '"><span>' + esc(o) + '</span></label>';
    }).join('');
    app.innerHTML = card(
      '<h2>' + esc(A.title) + '</h2><p class="body-text">' + esc(A.question) + '</p>' +
      '<p class="scale-intro">' + esc(A.scale_intro) + '</p>' +
      '<div class="radio-list" id="trust-opts">' + aOpts + '</div>' +
      '<div class="divider"></div>' +
      '<h2>' + esc(B.title) + '</h2><p class="body-text">' + esc(B.stem) + '</p>' +
      '<p class="scale-intro">' + esc(B.scale_intro) + '</p>' +
      '<div class="option-anchors">' + B.anchors.map(esc).join(' ') + '</div>' +
      likertBlock(B.items, 'pas', B.points) +
      '<div class="divider"></div>' +
      '<p class="body-text">' + esc(C.question) + '</p>' +
      '<div class="radio-list" id="freq-opts">' + cOpts + '</div>' +
      actions({ next: p.button, disabled: true }));
    function collect() {
      var t = app.querySelector('input[name="trust"]:checked');
      var f = app.querySelector('input[name="freq"]:checked');
      var pas = collectLikert(B.items, 'pas', B.save_as);
      if (!t || !f || !pas) return null;
      var d = Object.assign({}, pas);
      d[A.save_as] = Number(t.value); d[C.save_as] = Number(f.value);
      return d;
    }
    app.querySelectorAll('.optline, .likert input').forEach(function (r) {
      r.onchange = function () { $('go').disabled = !collect(); };
    });
    $('go').onclick = function () { doStep('trust_pas_freq', collect(), this); };
  }

  // ------------------------------------------------------------ Page 13 人口统计
  function renderDemographics() {
    var p = P('demographics'), qs = p.questions;
    var html = '<h2>' + esc(qs[0].label) + '</h2><p class="scale-intro">' + esc(qs[0].hint) + '</p>' +
      '<input class="compose-text" type="number" step="1" id="age" style="max-width:220px">';
    [1, 2].forEach(function (i) {
      html += '<div class="divider"></div><h2>' + esc(qs[i].label) + '</h2><div class="radio-list" id="d-' + i + '">' +
        qs[i].options.map(function (o, j) {
          return '<label class="optline" data-val="' + esc(qs[i].codes[j]) + '"><input type="radio" name="d' + i +
            '" value="' + esc(qs[i].codes[j]) + '"><span>' + esc(o) + '</span></label>';
        }).join('') + '</div>';
    });
    app.innerHTML = card(html + actions({ next: p.button, disabled: true }));
    function collect() {
      var age = $('age').value;
      var g = app.querySelector('input[name="d1"]:checked');
      var e = app.querySelector('input[name="d2"]:checked');
      if (age === '' || !Number.isInteger(Number(age)) || !g || !e) return null;
      return { AGE: Number(age), GENDER: g.value, EDU: e.value };
    }
    app.querySelectorAll('.optline, #age').forEach(function (r) {
      r.oninput = r.onchange = function () { $('go').disabled = !collect(); };
    });
    $('go').onclick = function () { doStep('demographics', collect(), this); };
  }

  // ------------------------------------------------------------ Page 14 结束
  function renderComplete() {
    var p = P('complete');
    app.innerHTML = card('<div class="center-text">' + h1(p.title) + paras(p.body) + '</div>');
  }

  var RENDER = {
    consent: renderConsent, screening: renderScreening, scenario: renderScenario,
    importance: renderImportance, overview: renderOverview,
    initial_choice: function () { renderChoice('initial_choice'); },
    cco_t0: function () { renderCCO('cco_t0'); },
    ai_chat: renderAI,
    cco_t1: function () { renderCCO('cco_t1'); },
    search: renderSearch,
    final_choice: function () { renderChoice('final_choice'); },
    cco_t2_des: renderCCO2DES, trust_pas_freq: renderTrustPasFreq,
    demographics: renderDemographics, complete: renderComplete
  };
  function render() {
    (RENDER[S.st.stage] || renderComplete)();
    window.scrollTo(0, 0);
  }

  async function boot() {
    S.preview = q.get('preview') === '1';
    S.token = q.get('token') || 'RESEARCHER_CHANGE_ME';
    S.cond = q.get('cond');
    var key = S.preview ? 's1_pid_preview' : 's1_pid';
    try {
      S.cfg = await get('/api/s1/config');
      var body = {};
      if (q.get('new') === '1') body.new = true;
      else body.resume_id = localStorage.getItem(key) || '';
      if (S.preview && S.cond) body.force_condition = S.cond;
      S.st = await post('/api/s1/session/start', body);
      S.pid = S.st.participant_id;
      localStorage.setItem(key, S.pid);
      render();
    } catch (e) { app.innerHTML = ''; }
  }
  boot();
})();
