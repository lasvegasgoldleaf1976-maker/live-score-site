/* TierMaker 宿主页面：加载插件、渲染等级表（拖拽） */
(function () {
  "use strict";

  const TIERS = [
    { id: "S", label: "S", color: "#ff9db1" },
    { id: "A", label: "A", color: "#ffc98a" },
    { id: "B", label: "B", color: "#ffe88a" },
    { id: "C", label: "C", color: "#b9e4a8" },
    { id: "D", label: "D", color: "#a9d4f5" }
  ];
  const ASSIGN_KEY = "tiermaker:tier-assignments";

  let assignments = loadAssignments();
  let snapshot = null;

  function esc(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function loadAssignments() {
    try {
      const parsed = JSON.parse(localStorage.getItem(ASSIGN_KEY) || "{}");
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }

  function saveAssignments() {
    try {
      localStorage.setItem(ASSIGN_KEY, JSON.stringify(assignments));
    } catch {
      /* ignore quota errors */
    }
  }

  function buildTierList() {
    const box = document.getElementById("tierlist");
    box.innerHTML = TIERS.map(
      (tier) => `
      <div class="tier-row">
        <div class="tier-label" style="background:${tier.color}">${tier.label}</div>
        <div class="tier-drop" data-tier="${tier.id}"></div>
      </div>`
    ).join("");

    box.addEventListener("dragover", (ev) => {
      const drop = ev.target.closest(".tier-drop");
      if (!drop) return;
      ev.preventDefault();
      drop.classList.add("is-over");
    });
    box.addEventListener("dragleave", (ev) => {
      const drop = ev.target.closest(".tier-drop");
      if (drop) drop.classList.remove("is-over");
    });
    box.addEventListener("drop", (ev) => {
      const drop = ev.target.closest(".tier-drop");
      if (!drop) return;
      ev.preventDefault();
      drop.classList.remove("is-over");
      const id = ev.dataTransfer.getData("text/plain");
      if (!id) return;
      assignments[id] = drop.dataset.tier;
      saveAssignments();
      renderTierList();
    });

    const pool = document.getElementById("tier-pool");
    pool.addEventListener("dragover", (ev) => ev.preventDefault());
    pool.addEventListener("drop", (ev) => {
      ev.preventDefault();
      const id = ev.dataTransfer.getData("text/plain");
      if (!id) return;
      delete assignments[id];
      saveAssignments();
      renderTierList();
    });
  }

  function createCard(option, assigned) {
    const card = document.createElement("div");
    card.className = "tier-card" + (assigned ? " is-assigned" : "");
    card.draggable = true;
    card.dataset.optionId = option.id;
    card.textContent = option.name;
    card.addEventListener("dragstart", (ev) => {
      ev.dataTransfer.setData("text/plain", option.id);
      ev.dataTransfer.effectAllowed = "move";
    });
    if (assigned) {
      card.title = "点击移出等级";
      card.addEventListener("click", () => {
        delete assignments[option.id];
        saveAssignments();
        renderTierList();
      });
    }
    return card;
  }

  function renderTierList() {
    if (!snapshot) return;
    for (const drop of document.querySelectorAll(".tier-drop")) drop.innerHTML = "";
    const pool = document.getElementById("tier-pool");
    pool.innerHTML = "";

    for (const option of snapshot.options || []) {
      const tierId = assignments[option.id];
      const tier = TIERS.find((t) => t.id === tierId);
      const card = createCard(option, Boolean(tier));
      if (tier) {
        const drop = document.querySelector(`.tier-drop[data-tier="${tier.id}"]`);
        if (drop) drop.appendChild(card);
        else pool.appendChild(card);
      } else {
        pool.appendChild(card);
      }
    }

    if (!snapshot.options || snapshot.options.length === 0) {
      pool.innerHTML = '<span class="pool-hint">暂无候选演出（在下方插件里添加）</span>';
    }
  }

  function loadCss(href) {
    return new Promise((resolve) => {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = href;
      link.onload = resolve;
      link.onerror = resolve;
      document.head.appendChild(link);
    });
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.onload = resolve;
      script.onerror = () => reject(new Error("加载失败: " + src));
      document.body.appendChild(script);
    });
  }

  async function boot() {
    buildTierList();
    document.getElementById("tier-reset").addEventListener("click", () => {
      assignments = {};
      saveAssignments();
      renderTierList();
    });

    let plugins = [];
    try {
      const response = await fetch("/api/plugins");
      plugins = (await response.json()).plugins || [];
    } catch (error) {
      console.error("读取插件清单失败", error);
    }

    for (const plugin of plugins) {
      if (plugin.styles) await loadCss(plugin.styles);
      await loadScript(plugin.client);
    }

    const mount = document.getElementById("plugin-mount");
    for (const plugin of plugins) {
      const entry = window.TierMakerPlugins && window.TierMakerPlugins[plugin.id];
      if (!entry || typeof entry.mount !== "function") continue;
      const block = document.createElement("div");
      block.className = "plugin-block";
      block.dataset.pluginId = plugin.id;
      mount.appendChild(block);
      try {
        entry.mount(block);
      } catch (error) {
        console.error("插件挂载失败", plugin.id, error);
      }
    }

    try {
      snapshot = await (await fetch("/api/scoreboard/snapshot")).json();
      renderTierList();
    } catch {
      /* 插件加载后会有快照事件 */
    }

    window.addEventListener("tm:score-snapshot", (ev) => {
      snapshot = ev.detail;
      renderTierList();
    });
  }

  boot();
})();
