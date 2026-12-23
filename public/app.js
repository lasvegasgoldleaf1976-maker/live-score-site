/* 观演评分插件 · Client 端（原生 DOM，无依赖） */
(function () {
  "use strict";

  const PLUGIN_ID = "scoreboard";
  const SERIES_COLORS = ["#e2445c", "#2f6fed", "#17a673", "#a35bd6", "#e08b1b", "#0e9fb5"];

  const state = {
    root: null,
    snapshot: null,
    optionId: null,
    mode: "live",
    drafts: {},
    voter: "",
    compare: new Set(),
    compareInitialized: false,
    connected: false,
    compareNote: ""
  };

  function esc(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function fmt(value) {
    return typeof value === "number" ? value.toFixed(2) : "—";
  }

  function seriesKey(optionId, mode) {
    return optionId + "|" + mode;
  }

  function getClientId() {
    try {
      let id = localStorage.getItem("tiermaker:score-client-id");
      if (!id) {
        id =
          window.crypto && crypto.randomUUID
            ? crypto.randomUUID()
            : String(Date.now()) + Math.random().toString(16).slice(2);
        localStorage.setItem("tiermaker:score-client-id", id);
      }
      return id;
    } catch {
      return "";
    }
  }

  function getDraft() {
    const key = seriesKey(state.optionId, state.mode);
    if (!state.drafts[key]) {
      const draft = {};
      for (const d of state.snapshot.dimensions) draft[d.id] = { value: 7, skip: false };
      state.drafts[key] = draft;
    }
    return state.drafts[key];
  }

  function el(selector) {
    return state.root.querySelector(selector);
  }

  /* ------------------------------------------------------------------ */

  const SHELL = `
    <div class="tm-plugin">
      <header class="tm-head">
        <div>
          <h2 class="tm-title">观演评分</h2>
          <p class="tm-sub">7 个维度加权 · 现地 / 配信分开评分 · 可跳过任意维度 · 全员实时平均</p>
        </div>
        <span class="tm-conn" id="tm-conn">连接中…</span>
      </header>

      <div class="tm-grid">
        <section class="tm-card">
          <div class="tm-card-title">我的评分</div>
          <div class="tm-pick-row">
            <label class="tm-field tm-option-field">演出
              <select id="tm-option"></select>
            </label>
            <div class="tm-modes" role="group" aria-label="评分模式">
              <button type="button" class="tm-mode-btn" data-mode="live">现地</button>
              <button type="button" class="tm-mode-btn" data-mode="stream">配信</button>
            </div>
          </div>
          <div id="tm-dims" class="tm-dims"></div>
          <div id="tm-preview" class="tm-preview" aria-live="polite"></div>
          <div class="tm-submit-row">
            <label class="tm-field tm-voter-field">昵称（选填）
              <input id="tm-voter" type="text" maxlength="20" placeholder="匿名">
            </label>
            <button id="tm-submit" class="tm-primary" type="button">提交评分</button>
          </div>
          <div id="tm-msg" class="tm-msg" role="status" aria-live="polite"></div>
          <p class="tm-tip">勾选「跳过」的维度不计分，也不参与加权：总分 = Σ(得分 × 权重) ÷ 已评维度权重之和。</p>
        </section>

        <section class="tm-card">
          <div class="tm-card-title">全部选项平均得分 <span class="tm-live-dot" id="tm-live-dot" title="通过 SSE 实时更新">实时</span> <span class="tm-muted" id="tm-updated"></span></div>
          <div id="tm-board" aria-live="polite"></div>
          <div id="tm-detail" class="tm-detail"></div>
        </section>
      </div>

      <section class="tm-card">
        <div class="tm-card-title">雷达图对比 <span class="tm-muted">（勾选 2–4 个系列叠加对比）</span></div>
        <div class="tm-radar-wrap">
          <svg id="tm-radar" class="tm-radar" viewBox="0 0 460 400" role="img" aria-label="维度平均分雷达图"></svg>
          <div id="tm-compare" class="tm-compare"></div>
        </div>
        <div id="tm-legend" class="tm-legend"></div>
      </section>

      <section class="tm-card">
        <div class="tm-card-title">候选演出</div>
        <div id="tm-option-list" class="tm-option-list"></div>
        <form id="tm-add-form" class="tm-add-form">
          <input id="tm-add-name" type="text" maxlength="60" placeholder="新增一个候选演出…" aria-label="新增候选演出名称">
          <button type="submit">添加</button>
        </form>
        <div id="tm-add-msg" class="tm-msg" role="status" aria-live="polite"></div>
      </section>
    </div>
  `;

  /* ------------------------------------------------------------------ */

  function mount(root) {
    state.root = root;
    state.snapshot = null;
    state.optionId = null;
    state.drafts = {};
    state.compare = new Set();
    state.compareInitialized = false;
    state.connected = false;

    root.innerHTML = '<div class="tm-loading">正在加载观演评分…</div>';
    fetch("/api/scoreboard/snapshot")
      .then((res) => res.json())
      .then((snap) => {
        state.snapshot = snap;
        root.innerHTML = SHELL;
        bind();
        render();
        connectSse();
      })
      .catch((error) => {
        root.innerHTML = `<div class="tm-error">评分插件加载失败：${esc(error.message)}</div>`;
      });
  }

  function bind() {
    const root = state.root;

    root.addEventListener("click", (ev) => {
      const modeBtn = ev.target.closest("[data-mode]");
      if (modeBtn) {
        state.mode = modeBtn.dataset.mode;
        setMessage("", "");
        render();
        return;
      }
      const row = ev.target.closest("[data-option-row]");
      if (row) {
        state.optionId = row.dataset.optionRow;
        setMessage("", "");
        render();
        return;
      }
      if (ev.target.closest("#tm-submit")) {
        submitScore();
        return;
      }
      if (ev.target.closest("[data-clear-compare]")) {
        state.compare.clear();
        render();
      }
    });

    root.addEventListener("change", (ev) => {
      if (ev.target.id === "tm-option") {
        state.optionId = ev.target.value;
        setMessage("", "");
        render();
        return;
      }
      if (ev.target.matches("[data-skip]")) {
        getDraft()[ev.target.dataset.skip].skip = ev.target.checked;
        setMessage("", "");
        renderDims();
        return;
      }
      if (ev.target.matches("[data-cmp]")) {
        const key = ev.target.dataset.cmp;
        state.compareNote = "";
        if (ev.target.checked) {
          if (state.compare.size >= 4) {
            ev.target.checked = false;
            state.compareNote = "最多同时对比 4 个系列，请先取消一个。";
            renderCompare();
            return;
          }
          state.compare.add(key);
        } else {
          state.compare.delete(key);
        }
        renderCompare();
        renderRadar();
      }
    });

    root.addEventListener("input", (ev) => {
      if (ev.target.matches("[data-slider]")) {
        const draft = getDraft();
        draft[ev.target.dataset.slider].value = Number(ev.target.value);
        const output = ev.target.parentElement.querySelector(".tm-dim-val");
        if (output) output.textContent = Number(ev.target.value).toFixed(1);
        updatePreview();
      }
      if (ev.target.id === "tm-voter") state.voter = ev.target.value;
    });

    root.addEventListener("keydown", (ev) => {
      if (
        (ev.key === "Enter" || ev.key === " ") &&
        ev.target.matches &&
        ev.target.matches("[data-option-row]")
      ) {
        ev.preventDefault();
        state.optionId = ev.target.dataset.optionRow;
        setMessage("", "");
        render();
      }
    });

    root.addEventListener("submit", (ev) => {
      if (ev.target.id === "tm-add-form") {
        ev.preventDefault();
        addOption();
      }
    });
  }

  function connectSse() {
    const source = new EventSource("/api/scoreboard/events");
    source.addEventListener("snapshot", (ev) => {
      try {
        state.snapshot = JSON.parse(ev.data);
        render();
        window.dispatchEvent(new CustomEvent("tm:score-snapshot", { detail: state.snapshot }));
      } catch {
        /* ignore malformed frame */
      }
    });
    source.onopen = () => {
      state.connected = true;
      renderConn();
    };
    source.onerror = () => {
      state.connected = false;
      renderConn();
    };
  }

  /* ------------------------------------------------------------------ */

  function render() {
    const snap = state.snapshot;
    if (!snap || !state.root) return;

    if (!snap.options.some((o) => o.id === state.optionId)) {
      state.optionId = snap.options.length ? snap.options[0].id : null;
    }

    const focused = document.activeElement;
    const editingSelect = focused && focused.id === "tm-option";
    const editingSlider = focused && focused.matches && focused.matches("[data-slider]");
    if (!editingSelect) renderOptions();
    renderModes();
    if (!editingSlider) renderDims();
    else updatePreview();
    renderBoard();
    renderDetail();
    renderCompare();
    renderRadar();
    renderOptionList();
    renderConn();
  }

  function renderOptions() {
    const select = el("#tm-option");
    if (!select) return;
    const snap = state.snapshot;
    select.innerHTML = snap.options
      .map(
        (o) =>
          `<option value="${esc(o.id)}"${o.id === state.optionId ? " selected" : ""}>${esc(o.name)}</option>`
      )
      .join("");
    select.disabled = snap.options.length === 0;
  }

  function renderModes() {
    for (const btn of state.root.querySelectorAll("[data-mode]")) {
      const active = btn.dataset.mode === state.mode;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
    }
  }

  function renderDims() {
    const host = el("#tm-dims");
    if (!host || !state.snapshot) return;
    const draft = getDraft();
    host.innerHTML = state.snapshot.dimensions
      .map((d) => {
        const st = draft[d.id];
        return `
        <div class="tm-dim${st.skip ? " is-skipped" : ""}">
          <div class="tm-dim-head">
            <span class="tm-dim-name">${esc(d.name)}</span>
            <span class="tm-dim-weight">${d.weight}%</span>
          </div>
          <input type="range" min="0" max="10" step="0.5" value="${st.value}"
                 data-slider="${esc(d.id)}" aria-label="${esc(d.name)}得分" ${st.skip ? "disabled" : ""}>
          <output class="tm-dim-val">${st.skip ? "跳过" : Number(st.value).toFixed(1)}</output>
          <label class="tm-skip-label"><input type="checkbox" data-skip="${esc(d.id)}" aria-label="跳过${esc(d.name)}"${st.skip ? " checked" : ""}> 跳过</label>
        </div>`;
      })
      .join("");
    updatePreview();
  }

  function updatePreview() {
    const node = el("#tm-preview");
    if (!node || !state.snapshot) return;
    const draft = getDraft();
    let weighted = 0;
    let weightSum = 0;
    for (const d of state.snapshot.dimensions) {
      const st = draft[d.id];
      if (st.skip) continue;
      weighted += st.value * d.weight;
      weightSum += d.weight;
    }
    node.textContent = weightSum
      ? `预估总分 ${(weighted / weightSum).toFixed(2)} / 10（已评 ${weightSum}% 权重）`
      : "预估总分 —（全部跳过）";
  }

  function renderBoard() {
    const host = el("#tm-board");
    if (!host) return;
    const snap = state.snapshot;

    if (snap.options.length === 0) {
      host.innerHTML = '<p class="tm-empty">还没有候选演出，先在下方添加一个。</p>';
      return;
    }

    const rows = snap.options.map((o) => ({
      option: o,
      live: snap.stats[o.id] ? snap.stats[o.id].live : null,
      stream: snap.stats[o.id] ? snap.stats[o.id].stream : null
    }));

    rows.sort((a, b) => {
      const av = a[state.mode] && a[state.mode].average !== null ? a[state.mode].average : -1;
      const bv = b[state.mode] && b[state.mode].average !== null ? b[state.mode].average : -1;
      return bv - av;
    });

    host.innerHTML = `
      <table class="tm-table">
        <thead>
          <tr><th>#</th><th>选项</th><th>现地</th><th>配信</th><th>评分数（当前模式）</th></tr>
        </thead>
        <tbody>
          ${rows
            .map((r, i) => {
              const selected = r.option.id === state.optionId;
              const cur = r[state.mode] || { count: 0 };
              return `<tr data-option-row="${esc(r.option.id)}" tabindex="0" class="${selected ? "is-selected" : ""}">
                <td class="tm-rank">${i + 1}</td>
                <td class="tm-option-name">${esc(r.option.name)}</td>
                <td>${fmt(r.live && r.live.average)}</td>
                <td>${fmt(r.stream && r.stream.average)}</td>
                <td>${cur.count || 0}</td>
              </tr>`;
            })
            .join("")}
        </tbody>
      </table>
      <p class="tm-table-note">按当前模式「${state.mode === "live" ? "现地" : "配信"}」的平均分排序 · 满分 10 分 · 评分实时更新</p>
    `;
  }

  function renderDetail() {
    const host = el("#tm-detail");
    if (!host || !state.snapshot) return;
    const snap = state.snapshot;
    const option = snap.options.find((o) => o.id === state.optionId);
    const bucket = snap.stats[state.optionId] ? snap.stats[state.optionId][state.mode] : null;

    if (!option || !bucket || bucket.count === 0) {
      host.innerHTML = option
        ? `<p class="tm-empty">「${esc(option.name)}」· ${state.mode === "live" ? "现地" : "配信"} 还没有评分。</p>`
        : "";
      return;
    }

    host.innerHTML = `
      <div class="tm-detail-head">「${esc(option.name)}」· ${state.mode === "live" ? "现地" : "配信"} 的加权平均分
        <strong>${fmt(bucket.average)}</strong><span class="tm-muted">（${bucket.count} 份评分）</span>
      </div>
      <div class="tm-detail-grid">
        ${snap.dimensions
          .map((d) => {
            const item = bucket.dimensions[d.id];
            return `<div class="tm-detail-item"><span>${esc(d.name)}</span>
              <strong>${fmt(item.average)}</strong><span class="tm-muted">${d.weight}% · n=${item.count}</span></div>`;
          })
          .join("")}
      </div>`;
  }

  function seriesList() {
    const snap = state.snapshot;
    const list = [];
    for (const o of snap.options) {
      for (const m of snap.modes) {
        const bucket = snap.stats[o.id] ? snap.stats[o.id][m.id] : null;
        if (bucket && bucket.count > 0) {
          list.push({
            key: seriesKey(o.id, m.id),
            optionId: o.id,
            optionName: o.name,
            mode: m.id,
            modeName: m.name,
            bucket
          });
        }
      }
    }
    return list;
  }

  function renderCompare() {
    const host = el("#tm-compare");
    if (!host) return;
    const list = seriesList();

    if (!state.compareInitialized) {
      state.compareInitialized = true;
      for (const item of list) {
        if (item.optionId === state.optionId) state.compare.add(item.key);
        if (state.compare.size >= 2) break;
      }
      if (state.compare.size < 2) {
        for (const item of list) {
          if (state.compare.size >= 2) break;
          state.compare.add(item.key);
        }
      }
    }

    // 清掉已经不存在的系列
    for (const key of [...state.compare]) {
      if (!list.some((item) => item.key === key)) state.compare.delete(key);
    }

    if (list.length === 0) {
      host.innerHTML = '<p class="tm-empty">还没有平均分数据，提交第一条评分后即可对比。</p>';
      return;
    }

    host.innerHTML = `
      <div class="tm-compare-head">
        <span>选择对比系列（已选 ${state.compare.size}/4）${state.compareNote ? `<b class="tm-compare-note">${esc(state.compareNote)}</b>` : ""}</span>
        <button type="button" class="tm-linkbtn" data-clear-compare>清空</button>
      </div>
      <div class="tm-compare-list">
        ${list
          .map((item, i) => {
            const checked = state.compare.has(item.key);
            const color = SERIES_COLORS[i % SERIES_COLORS.length];
            return `<label class="tm-compare-item">
              <input type="checkbox" data-cmp="${esc(item.key)}" ${checked ? "checked" : ""}>
              <i class="tm-swatch" style="background:${color}"></i>
              <span>${esc(item.optionName)} · ${esc(item.modeName)}</span>
              <b>${fmt(item.bucket.average)}</b>
            </label>`;
          })
          .join("")}
      </div>`;
  }

  function radarPolygon(values, radius, cx, cy) {
    return values
      .map((v, i) => {
        const angle = -Math.PI / 2 + (i * 2 * Math.PI) / values.length;
        const r = (Math.max(0, Math.min(10, v)) / 10) * radius;
        return `${(cx + r * Math.cos(angle)).toFixed(1)},${(cy + r * Math.sin(angle)).toFixed(1)}`;
      })
      .join(" ");
  }

  function renderRadar() {
    const svg = el("#tm-radar");
    if (!svg || !state.snapshot) return;

    const dims = state.snapshot.dimensions;
    const cx = 230;
    const cy = 205;
    const radius = 135;
    const n = dims.length;

    const rings = [2, 4, 6, 8, 10]
      .map(
        (v) =>
          `<polygon points="${radarPolygon(Array(n).fill(v), radius, cx, cy)}" fill="none" stroke="#d8d5cf" stroke-width="1"/>` +
          `<text x="${cx + 5}" y="${(cy - (v / 10) * radius + 4).toFixed(1)}" font-size="10" fill="#9a958a">${v}</text>`
      )
      .join("");

    const axes = dims
      .map((d, i) => {
        const angle = -Math.PI / 2 + (i * 2 * Math.PI) / n;
        const x = cx + radius * Math.cos(angle);
        const y = cy + radius * Math.sin(angle);
        const lx = cx + (radius + 28) * Math.cos(angle);
        const ly = cy + (radius + 28) * Math.sin(angle);
        const anchor = Math.cos(angle) > 0.25 ? "start" : Math.cos(angle) < -0.25 ? "end" : "middle";
        return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#d8d5cf" stroke-width="1"/>
          <text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${anchor}" dominant-baseline="middle" font-size="13" fill="#3c3a35">${esc(d.name)}</text>`;
      })
      .join("");

    const list = seriesList();
    const chosen = list.filter((item) => state.compare.has(item.key));

    let seriesSvg = "";
    let legend = "";
    chosen.forEach((item, i) => {
      const color = SERIES_COLORS[list.indexOf(item) % SERIES_COLORS.length];
      const values = dims.map((d) => item.bucket.dimensions[d.id].average ?? 0);
      seriesSvg += `<polygon points="${radarPolygon(values, radius, cx, cy)}" fill="${color}" fill-opacity="0.16" stroke="${color}" stroke-width="2.2"/>`;
      legend += `<span class="tm-legend-item"><i class="tm-swatch" style="background:${color}"></i>${esc(item.optionName)} · ${esc(item.modeName)} <b>${fmt(item.bucket.average)}</b></span>`;
    });

    svg.innerHTML = `${rings}${axes}${seriesSvg}`;
    const legendBox = el("#tm-legend");
    if (legendBox) legendBox.innerHTML = legend;
  }

  function renderOptionList() {
    const host = el("#tm-option-list");
    if (!host) return;
    const snap = state.snapshot;
    host.innerHTML = snap.options.length
      ? snap.options
          .map(
            (o) => `<span class="tm-option-chip">${esc(o.name)}
              <em>${snap.stats[o.id] ? snap.stats[o.id].live.count + snap.stats[o.id].stream.count : 0} 份</em></span>`
          )
          .join("")
      : '<span class="tm-empty">暂无候选演出</span>';
  }

  function renderConn() {
    const node = el("#tm-conn");
    if (!node) return;
    node.textContent = state.connected ? "● 实时已连接" : "○ 重连中…";
    node.classList.toggle("is-online", state.connected);
    const dot = el("#tm-live-dot");
    if (dot) dot.classList.toggle("is-off", !state.connected);
    const updated = el("#tm-updated");
    if (updated && state.snapshot && state.snapshot.updatedAt) {
      try {
        updated.textContent =
          "更新于 " + new Date(state.snapshot.updatedAt).toLocaleTimeString("zh-CN", { hour12: false });
      } catch {
        updated.textContent = "";
      }
    }
  }

  /* ------------------------------------------------------------------ */

  function setMessage(type, text) {
    const node = el("#tm-msg");
    if (!node) return;
    node.textContent = text || "";
    node.className = "tm-msg" + (type ? " is-" + type : "");
  }

  function setAddMessage(type, text) {
    const node = el("#tm-add-msg");
    if (!node) return;
    node.textContent = text || "";
    node.className = "tm-msg" + (type ? " is-" + type : "");
  }

  async function submitScore() {
    if (!state.snapshot) return;
    if (!state.optionId) {
      setMessage("error", "还没有候选演出：请先在下方「候选演出」里添加一个。");
      return;
    }
    const draft = getDraft();
    const scores = {};
    let scoredCount = 0;
    for (const d of state.snapshot.dimensions) {
      const st = draft[d.id];
      if (st.skip) scores[d.id] = null;
      else {
        scores[d.id] = st.value;
        scoredCount += 1;
      }
    }
    if (scoredCount === 0) {
      setMessage("error", "至少给一个维度打分（或取消勾选「跳过」）。");
      return;
    }

    const button = el("#tm-submit");
    if (button) button.disabled = true;
    try {
      const response = await fetch("/api/scoreboard/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          optionId: state.optionId,
          mode: state.mode,
          scores,
          voter: state.voter,
          clientId: getClientId()
        })
      });
      const data = await response.json();
      if (!response.ok) {
        setMessage("error", (data.error && data.error.message) || "提交失败");
        return;
      }
      state.snapshot = data.snapshot;
      render();
      window.dispatchEvent(new CustomEvent("tm:score-snapshot", { detail: state.snapshot }));
      setMessage(
        "ok",
        (data.updated ? "已更新你的评分" : "已提交评分") +
          " · 平均分已实时更新（已评 " + scoredCount + " 个维度）"
      );
    } catch (error) {
      setMessage("error", "提交失败：" + error.message);
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function addOption() {
    const input = el("#tm-add-name");
    if (!input) return;
    const name = input.value.trim();
    if (!name) {
      setAddMessage("error", "请输入演出名称。");
      return;
    }
    try {
      const response = await fetch("/api/scoreboard/options", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name })
      });
      const data = await response.json();
      if (!response.ok) {
        setAddMessage("error", (data.error && data.error.message) || "添加失败");
        return;
      }
      state.snapshot = data.snapshot;
      state.optionId = data.option.id;
      input.value = "";
      render();
      window.dispatchEvent(new CustomEvent("tm:score-snapshot", { detail: state.snapshot }));
      setAddMessage("ok", "已添加候选演出：" + name);
    } catch (error) {
      setAddMessage("error", "添加失败：" + error.message);
    }
  }

  window.TierMakerPlugins = window.TierMakerPlugins || {};
  window.TierMakerPlugins[PLUGIN_ID] = { mount };
})();
