/* Theme boot (ADR-0043, ADR-0160 §4).
   Loaded as a classic script in <head> — the CSP has no 'unsafe-inline', so
   this cannot live inline in index.html. Stamps the RESOLVED Theme,
   data-theme="light"|"black"|"classic", on <html> before first paint; the CSS
   (packages/glass) keys one block of tokens on each value. Two keys feed it:
   the Theme preference "maxprice-theme" ("light" | "dark", absent for Match
   the system) and the Dark theme "maxprice-dark-theme" ("classic", absent for
   Black). Any other stored value reads as absent, so an upgraded install
   with a stored "dark" shows Black and nothing migrates (ADR-0160 §3). While
   the preference is Match the system, OS flips re-stamp live; the in-app
   theme controls (lib/theme.ts) write the same keys and re-stamp on change.
   Kept byte-identical in all three copies: apps/desktop, apps/hub-desktop
   and apps/guide, each under public/theme-boot.js (the guide's test holds
   them so). The Hub page never writes either key, so it shows Light or
   Black by the browser's setting (ADR-0160 §7). The guide's Theme control
   (apps/guide/public/theme-toggle.js, ADR-0174) writes the Theme preference
   alone, by this script's rule, so the guide shows Light or Black too. */
(function () {
  var mq = window.matchMedia("(prefers-color-scheme: dark)");
  function read(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null; /* storage denied — fall through to the defaults */
    }
  }
  function stamp() {
    var pref = read("maxprice-theme");
    var dark = pref === "dark" || (pref !== "light" && mq.matches);
    var darkTheme = read("maxprice-dark-theme") === "classic" ? "classic" : "black";
    document.documentElement.dataset.theme = dark ? darkTheme : "light";
  }
  stamp();
  mq.addEventListener("change", stamp);
})();
