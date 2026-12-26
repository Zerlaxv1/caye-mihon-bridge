// Which extensions need the browser built into Suwayomi.
// Extensions that open a site in Suwayomi's built-in browser. No catalog says so: these come from reading
// keiyoushi/extensions-source at 450dc063 (2026-12-25), starting from "git grep -E 'runWebView|WebView\\('".
// The first ones cannot show any chapter without it, the others only need it for some titles or accounts.
var NEED_BROWSER = (
  "all.capibaratraductor es.capibaratraductor all.comikey all.lunaranime all.manhwadashraw ar.procomic " +
  "en.coffeemangaunoriginal en.ero18x en.templescan es.catmanhwas es.echomanga es.emperorscan es.komiwa es.kumanga es.yupmanga " +
  "fr.epsilonscan fr.japscan fr.scanmanga fr.softepsilonscan id.holotoon ja.mangarawbest ko.sbxh " +
  "pt.blitztoons pt.funktoon pt.sakuramangas tr.mangatr vi.damconuong vi.dualeotruyen vi.goctruyentranhvui " +
  "vi.hv2tcomics zh.bilimanga"
).split(" ");

var MAY_NEED_BROWSER = (
  "all.jagodibuja all.mangaup all.namicomi all.toonsutra en.comix en.hiperdex en.inkr es.ikigaimangas " +
  "id.voratoon ja.bookwalkerjp ja.zebrack pt.hipercool pt.hipertoon tr.araznovel vi.luvaholic vi.yurigarden"
).split(" ");

export var NO_BROWSER = "This site needs Suwayomi's built-in browser, which is off (KCEF_ENABLED).";

export function browserNeed(pkgName) {
  var name = String(pkgName || "").replace(/^eu\.kanade\.tachiyomi\.extension\./, "");
  return NEED_BROWSER.indexOf(name) !== -1 ? "always" : MAY_NEED_BROWSER.indexOf(name) !== -1 ? "sometimes" : "";
}

export function isBlocked(source, suwayomi) {
  return !!suwayomi && suwayomi.kcefEnabled === false && !!source && !!source.extension && browserNeed(source.extension.pkgName) === "always";
}
