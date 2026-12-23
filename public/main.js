/* 观演评分网站入口：把评分界面挂载到 #app */
(function () {
  "use strict";
  const root = document.getElementById("app");
  const plugin = window.TierMakerPlugins && window.TierMakerPlugins.scoreboard;
  if (root && plugin) plugin.mount(root);
})();
