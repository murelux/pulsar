// Runs before the page is painted, so a visitor never sees a flash of the
// wrong light/dark or theme-family palette on reload.
(function () {
  var system = matchMedia("(prefers-color-scheme: dark)").matches;
  var dark = system;
  try {
    var saved = localStorage.getItem("theme");
    var mode = localStorage.getItem("inkpond:mode");
    dark = saved ? saved === "dark" : mode === "dark" || (mode !== "light" && system);
  } catch (e) {
    // Storage is switched off for the site: the system's answer stands.
  }
  if (dark) document.documentElement.classList.add("dark");

  var family = "wraith";
  try {
    var siteScene = "";
    try {
      var cfg = localStorage.getItem("inkpond:config");
      if (cfg) siteScene = JSON.parse(cfg).scene || "";
    } catch (e) {}
    var active = localStorage.getItem("inkpond:scene") || localStorage.getItem("inkpond:scene-site") || siteScene || "wraith";
    if (active === "pond") family = "pond";
    else if (active === "bamboo" || active === "plum" || active === "pine") family = "ink";
    else family = "wraith";
  } catch (e) {
    family = "wraith";
  }
  document.documentElement.classList.add(family);
})();
