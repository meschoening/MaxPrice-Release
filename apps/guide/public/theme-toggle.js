/* The User guide's Theme control (ADR-0174 §2). Loaded with `defer`, and
   optional: the page ships the control hidden, and without this script the
   guide follows the browser, as theme-boot.js stamps it. The control holds
   the apps' Theme preference, "maxprice-theme" ("light" | "dark", absent for
   Match the system), on the guide's own origin. A choice stamps data-theme at
   once by theme-boot.js's rule, which its test holds equal; theme-boot.js
   re-reads the key whenever the system flips, so a chosen Theme holds and
   Match the system follows. The guide never writes the Dark theme,
   "maxprice-dark-theme", so its dark is Black (ADR-0160 §7, as ADR-0174
   amends it). Where storage is denied the control stays hidden: no choice
   could outlast the page. */
(function () {
  var KEY = "maxprice-theme";
  var control = document.querySelector(".theme-seg");
  if (!control) return;
  var buttons = control.querySelectorAll("button[data-theme-pref]");
  var mq = window.matchMedia("(prefers-color-scheme: dark)");

  try {
    localStorage.setItem("maxprice-theme-probe", "1");
    localStorage.removeItem("maxprice-theme-probe");
  } catch {
    return; /* storage denied — the control stays hidden */
  }

  function read(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }
  function preference() {
    var pref = read(KEY);
    return pref === "light" || pref === "dark" ? pref : "system";
  }
  /* theme-boot.js's stamp, applied when the preference changes. */
  function stamp() {
    var pref = read(KEY);
    var dark = pref === "dark" || (pref !== "light" && mq.matches);
    var darkTheme = read("maxprice-dark-theme") === "classic" ? "classic" : "black";
    document.documentElement.dataset.theme = dark ? darkTheme : "light";
  }
  function mark() {
    var pref = preference();
    for (var i = 0; i < buttons.length; i++) {
      var on = buttons[i].dataset.themePref === pref;
      buttons[i].setAttribute("aria-pressed", on ? "true" : "false");
      buttons[i].classList.toggle("active", on);
    }
  }
  function choose(pref) {
    try {
      if (pref === "system") localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, pref);
    } catch {
      /* denied since load — the page keeps its Theme */
    }
    stamp();
    mark();
  }

  for (var i = 0; i < buttons.length; i++) {
    buttons[i].addEventListener("click", choose.bind(null, buttons[i].dataset.themePref));
  }
  /* A choice made in another tab of the guide. */
  window.addEventListener("storage", function (event) {
    if (event.key !== KEY && event.key !== null) return;
    stamp();
    mark();
  });
  mark();
  control.hidden = false;
})();
