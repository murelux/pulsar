// Runs before the page is painted, so a visitor never sees a flash of the
// wrong light/dark or theme-family palette on reload.
(function () {
  function readKey(name) {
    return localStorage.getItem("pulsar:" + name) || localStorage.getItem("inkpond:" + name);
  }
  var system = matchMedia("(prefers-color-scheme: dark)").matches;
  var dark = system;
  try {
    var saved = localStorage.getItem("theme");
    var mode = readKey("mode");
    dark = saved ? saved === "dark" : mode === "dark" || (mode !== "light" && system);
  } catch (e) {
    // Storage is switched off for the site: the system's answer stands.
  }
  if (dark) document.documentElement.classList.add("dark");

  var family = "wraith";
  try {
    var siteScene = "";
    try {
      var cfg = readKey("config");
      if (cfg) siteScene = JSON.parse(cfg).scene || "";
    } catch (e) {}
    var active = readKey("scene") || readKey("scene-site") || siteScene || "wraith";
    if (active === "pond") family = "pond";
    else if (active === "bamboo" || active === "plum" || active === "pine") family = "ink";
    else family = "wraith";
  } catch (e) {
    family = "wraith";
  }
  document.documentElement.classList.add(family);
})();
