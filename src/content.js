/**
 * 苍穹 ERP（金蝶 Cloud Cosmic）工时表体验补丁
 * ------------------------------------------------------------------
 * 只做三件事，全部“文字驱动”，不依赖站点的哈希 class：
 *   1. 悬停跳动：靠 hover-fix.css 把悬停才出现的图标脱流（本文件不管）
 *   2. 增行/删行：克隆到网格正下方右对齐，点击转发给原按钮；
 *      转发前后保存/恢复滚动位置（首次增行会整表重建并把滚动归零）
 *   3. 列宽优化：项目/工时场景/汇报工时 各自按需加宽，
 *      加宽量**全部从「工作描述」扣**，保证表格总宽不变
 */
(function () {
  'use strict';
  if (window.__KD_HOVER_FIX__) return;
  window.__KD_HOVER_FIX__ = true;

  var DEFAULTS = {
    enabled: true,
    floatToolbar: true,
    widenProject: false,
    widenScene: false,
    widenHours: true
  };

  /* 目标列：匹配表头文字（去星号后）→ 目标宽度 */
  var COLUMN_TARGETS = [
    { key: 'widenProject', match: '项目', px: 260 },
    { key: 'widenScene', match: '工时场景', px: 160 },
    { key: 'widenHours', match: '汇报工时', px: 72 }
  ];
  var SHRINK_MATCH = '工作描述';   // 所有加宽量都从这一列扣
  var MIN_SHRINK = 80;             // 也不把它压得太狠

  var cfg = {};
  for (var k in DEFAULTS) cfg[k] = DEFAULTS[k];

  var layoutTimer = 0;
  var reapplyCount = 0;

  /* ---------------------------------------------------------------- 工具 */

  function normText(el) {
    return ((el && el.textContent) || '').replace(/\s+/g, '');
  }

  function cjkOnly(str) {
    return (str || '').replace(/[^\u4e00-\u9fa5]/g, '');
  }

  /**
   * 找“整棵子树文本恰好等于目标词”的最内层元素。
   * 用 normalize-space(.) 而不是 text()：真机按钮是
   * <a><i class="kdfont"></i>增行</a>，直接取 text() 取不到；
   * 外层与内层会同时命中，所以最后只保留最内层。
   */
  function deepestByText(scope, words) {
    var out = [];
    if (!scope) return out;
    for (var w = 0; w < words.length; w++) {
      var xp;
      try {
        xp = document.evaluate(
          ".//*[normalize-space(.)='" + words[w] + "']",
          scope, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
      } catch (e) { continue; }
      var taken = 0;
      for (var i = 0; i < xp.snapshotLength; i++) {
        var el = xp.snapshotItem(i);
        if (!el || !el.isConnected) continue;
        if (out.indexOf(el) !== -1) continue;
        out.push(el);
        if (++taken >= 8) break;
      }
    }
    var filtered = [];
    for (var a = 0; a < out.length; a++) {
      var outer = out[a], hasInner = false;
      for (var b = 0; b < out.length; b++) {
        if (b !== a && outer.contains && outer.contains(out[b])) { hasInner = true; break; }
      }
      if (!hasInner) filtered.push(outer);
    }
    return filtered;
  }

  /* ------------------------------------------------------------ 滚动保持 */

  function collectScrollSpots(orig) {
    var spots = [];
    var el = orig, guard = 0;
    while (el && el.nodeType === 1 && guard++ < 20) {
      if (el.scrollTop > 0) spots.push({ el: el, top: el.scrollTop });
      el = el.parentElement;
    }
    if (window.scrollY > 0) spots.push({ win: true, top: window.scrollY });
    return spots;
  }

  function restoreScrollSoon(spots) {
    if (!spots.length) return;
    var restore = function () {
      for (var i = 0; i < spots.length; i++) {
        var s = spots[i];
        if (s.win) {
          if (Math.abs(window.scrollY - s.top) > 2) window.scrollTo(window.pageXOffset || 0, s.top);
        } else if (s.el && s.el.isConnected && Math.abs(s.el.scrollTop - s.top) > 2) {
          s.el.scrollTop = s.top;
        }
      }
    };
    requestAnimationFrame(restore);
    setTimeout(restore, 60);
    setTimeout(restore, 200);
    setTimeout(restore, 500);
  }

  /* --------------------------------------------------------- 列宽等宽置换 */

  /**
   * 为一张表算出计划：需要加宽的列 + 从「工作描述」扣回的总量。
   * 计划只在首次计算时缓存，后续重设沿用同一组数字。
   */
  function planFor(table) {
    if (table.__kdhfPlan) return table.__kdhfPlan;

    var ths = table.querySelectorAll('th');
    var widths = {};
    var increase = 0;
    var shrinkIdx = -1;
    var shrinkW = 0;

    for (var i = 0; i < ths.length; i++) {
      var th = ths[i];
      var w = th.getBoundingClientRect().width;
      var txt = cjkOnly(normText(th));

      var tgt = null;
      for (var t = 0; t < COLUMN_TARGETS.length; t++) {
        if (COLUMN_TARGETS[t].match === txt) { tgt = COLUMN_TARGETS[t]; break; }
      }

      if (tgt) {
        if (!cfg[tgt.key]) continue;
        if (w < 1) continue;          // 隐藏的表头副本不算
        if (Math.abs(tgt.px - w) < 1) continue;   // 已经一样宽
        widths[th.cellIndex] = tgt.px;            // 变宽、变窄都生效
        if (tgt.px > w) increase += tgt.px - w;   // 只有变宽才需要从别处扣
      } else if (txt === SHRINK_MATCH && w > 0) {
        shrinkIdx = th.cellIndex;
        shrinkW = w;
      }
    }

    // 加宽多少，就从「工作描述」扣多少，保证总宽不变
    if (shrinkIdx >= 0 && increase > 0) {
      widths[shrinkIdx] = Math.max(MIN_SHRINK, shrinkW - increase);
    }

    // 硬约束：列宽总和不得超过容器，否则 kdtable 会出横向滚动并留出空白
    try {
      var colsAll = table.querySelectorAll('colgroup col');
      var base = 0;
      for (var ci = 0; ci < colsAll.length; ci++) {
        base += colsAll[ci].getBoundingClientRect().width;
      }
      var scope = table.closest('.kd-table-container') || table.parentElement;
      var avail = scope && scope.clientWidth ? scope.clientWidth : base;

      var newTotal = base;
      for (var k in widths) newTotal += widths[k] - colsAll[k].getBoundingClientRect().width;

      var over = newTotal - avail;
      if (over > 0 && shrinkIdx >= 0) {
        widths[shrinkIdx] = Math.max(60, widths[shrinkIdx] - over);
        newTotal = base;
        for (var k2 in widths) newTotal += widths[k2] - colsAll[k2].getBoundingClientRect().width;
      }
      if (newTotal > avail) {
        var factor = avail / newTotal;
        for (var k3 in widths) {
          widths[k3] = Math.max(60, Math.floor(widths[k3] * factor));
        }
      }
    } catch (e) {}

    table.__kdhfPlan = { widths: widths };
    return table.__kdhfPlan;
  }

  /** 同一网格里表头表、表体表是两张独立 table，都要写 */
  function applyPlan(table) {
    var plan = planFor(table);
    if (!plan || !plan.widths) return;

    var scope = table.closest('.kd-table-container') || table.parentElement || table;
    var tables = [table];
    var others = scope.querySelectorAll ? scope.querySelectorAll('table') : [];
    for (var i = 0; i < others.length; i++) {
      if (others[i] !== table) tables.push(others[i]);
    }

    for (var t = 0; t < tables.length; t++) {
      var cols = tables[t].querySelectorAll('colgroup col');
      for (var idx in plan.widths) {
        if (cols && cols[idx]) {
          cols[idx].style.setProperty('width', plan.widths[idx] + 'px', 'important');
        }
      }
    }

  }

  function sweepColumns(force) {
    var ths = document.querySelectorAll('th.kd-table-header-cell, th');
    var seen = [];
    for (var i = 0; i < ths.length; i++) {
      var table = ths[i].closest('table');
      if (!table || seen.indexOf(table) !== -1) continue;
      seen.push(table);

      var plan = planFor(table);
      if (!plan.widths || !Object.keys(plan.widths).length) continue;

      if (!table.hasAttribute('data-kdhf-widened')) {
        table.setAttribute('data-kdhf-widened', '1');
        applyPlan(table);
      } else if (force && reapplyCount < 5) {
        reapplyCount++;
        applyPlan(table);
      }
    }
  }

  /* ------------------------------------------------------------ 停靠按钮 */

  function findTableNear(bar) {
    var el = bar, k = 0;
    while (el && k++ < 5) {
      if (el !== bar && el.querySelector) {
        var t = el.querySelector('table');
        if (t) return t;
      }
      el = el.parentElement;
    }
    var sib = bar.nextElementSibling;
    while (sib) {
      if (sib.querySelector) {
        var t2 = sib.querySelector('table');
        if (t2) return t2;
      }
      sib = sib.nextElementSibling;
    }
    return null;
  }

  function climbBar(node) {
    var bar = node.parentElement, guard = 0;
    while (bar && bar !== document.body && guard++ < 6) {
      if (/增行/.test(normText(bar)) && /删行/.test(normText(bar))) return bar;
      bar = bar.parentElement;
    }
    return node.parentElement;
  }

  var gridSeq = 0;

  function dockOneGrid(gridBox, bar, allHits) {
    if (!gridBox || !gridBox.parentElement) return;

    if (!gridBox.getAttribute('data-kdhf-grid')) {
      gridBox.setAttribute('data-kdhf-grid', String(++gridSeq));
    }
    var gid = gridBox.getAttribute('data-kdhf-grid');
    var parent = gridBox.parentElement;

    // 该网格已有的停靠条（按 id 认）；多余的删掉
    var mine = null;
    var kids = parent.children;
    for (var i = kids.length - 1; i >= 0; i--) {
      var c = kids[i];
      if (!c.hasAttribute || !c.hasAttribute('data-kdhf-dock')) continue;
      if (c.getAttribute('data-kdhf-for') === gid) {
        if (mine) c.parentNode.removeChild(c);
        else mine = c;
      }
    }
    if (mine) {
      try {
        var w0 = Math.round(gridBox.getBoundingClientRect().width);
        if (w0 > 0) mine.style.setProperty('width', w0 + 'px', 'important');
      } catch (e) {}
      return;
    }

    var hits = [];
    if (allHits && bar) {
      for (var h = 0; h < allHits.length; h++) {
        if (bar.contains(allHits[h]) || allHits[h].parentElement === bar) hits.push(allHits[h]);
      }
    }
    if (!hits.length) hits = deepestByText(gridBox, ['增行', '删行']);
    if (!hits.length) return;

    var dock = document.createElement('div');
    dock.setAttribute('data-kdhf-dock', '1');
    dock.setAttribute('data-kdhf-for', gid);

    var cloned = 0;
    for (var b = 0; b < hits.length; b++) {
      var src = hits[b];
      var label = normText(src);
      if (label !== '增行' && label !== '删行') continue;
      var clone = src.cloneNode(true);
      clone.removeAttribute('id');
      clone.setAttribute('data-kdhf-clone', '1');
      (function (orig) {
        clone.addEventListener('click', function (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          var spots = collectScrollSpots(orig);
          try { orig.click(); } catch (e) {}
          restoreScrollSoon(spots);
        });
      })(src);
      dock.appendChild(clone);
      cloned++;
    }
    if (!cloned) return;

    if (bar && bar.style) bar.style.setProperty('display', 'none', 'important');

    parent.insertBefore(dock, gridBox.nextSibling);
    try {
      var tw = Math.round(gridBox.getBoundingClientRect().width);
      if (tw > 0) dock.style.setProperty('width', tw + 'px', 'important');
    } catch (e) {}
  }

  function sweepDock() {
    var hits = deepestByText(document.body, ['增行', '删行']);
    if (!hits.length) return;

    var seen = [];
    for (var i = 0; i < hits.length; i++) {
      if (hits[i].closest && hits[i].closest('[data-kdhf-dock]')) continue;
      if (hits[i].hasAttribute && hits[i].hasAttribute('data-kdhf-clone')) continue;

      var bar = climbBar(hits[i]);
      if (!bar || seen.indexOf(bar) !== -1) continue;
      seen.push(bar);

      var table = findTableNear(bar);
      if (!table) continue;
      var box = table.closest('.kd-table-container') || table.parentElement;
      if (!box) continue;
      dockOneGrid(box, bar, hits);
    }
  }


  /* --------------------------------------------------------------- 调度 */

  function sweep(force) {
    if (!cfg.enabled) return;
    try {
      sweepColumns(force === true);
      if (cfg.floatToolbar) sweepDock();
    } catch (e) { /* noop */ }
  }

  function scheduleSweep(delay) {
    if (layoutTimer) clearTimeout(layoutTimer);
    layoutTimer = setTimeout(function () { layoutTimer = 0; sweep(); }, delay || 250);
  }

  function watch() {
    if (!document.body) { setTimeout(watch, 300); return; }
    sweep();
    new MutationObserver(function () { scheduleSweep(400); })
      .observe(document.body, { childList: true, subtree: true });
    setTimeout(sweep, 800);
    setTimeout(sweep, 2000);
    [1000, 2000, 4000].forEach(function (ms) {
      setTimeout(function () { sweep(true); }, ms);
    });
  }

  var CFG_VERSION = 2;

  function migrate() {
    try {
      if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.sync) return;
      chrome.storage.sync.get({ kdhfCfgVersion: 0 }, function (v) {
        if (v && v.kdhfCfgVersion === CFG_VERSION) return;
        chrome.storage.sync.set({
          kdhfCfgVersion: CFG_VERSION,
          widenProject: false,
          widenScene: false,
          widenHours: true
        });
      });
    } catch (e) {}
  }

  function applyConfig(next) {
    for (var key in DEFAULTS) {
      if (Object.prototype.hasOwnProperty.call(next, key)) cfg[key] = next[key];
    }
    if (!cfg.enabled) return;
    // 配置变了：清掉缓存重新规划
    var tables = document.querySelectorAll('table');
    for (var i = 0; i < tables.length; i++) {
      tables[i].__kdhfPlan = null;
      tables[i].removeAttribute('data-kdhf-widened');
    }
    reapplyCount = 0;
    scheduleSweep(50);
  }

  try {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) {
      chrome.storage.sync.get(DEFAULTS, function (v) { applyConfig(v || DEFAULTS); });
      chrome.storage.onChanged.addListener(function (changes, area) {
        if (area !== 'sync') return;
        var next = {};
        for (var key in changes) next[key] = changes[key].newValue;
        applyConfig(next);
      });
    }
  } catch (e) { /* noop */ }

  migrate();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', watch, { once: true });
  } else {
    watch();
  }

  window.addEventListener('resize', function () { scheduleSweep(120); }, true);
})();
