/**
 * 悬停机制探针 v2 —— 在 ERP 页面 F12 控制台里整段粘贴运行
 * -----------------------------------------------------------------
 * 目的：抓住“鼠标移进单元格那一瞬间，到底哪个元素、哪个属性变了”。
 * 全程只读：只调 getBoundingClientRect / getComputedStyle，不点击、不修改页面。
 *
 * 前置：先把插件停掉（点图标关「禁用悬浮拉伸」，或 chrome://extensions 里停用），
 *       然后刷新页面。否则看到的是插件冻结后的值，不是站点原始行为。
 *
 * 用法：
 *   1. 粘贴本文件全部内容，回车（会提示已开启）。
 *   2. 把鼠标移到那格会跳的单元格上，停 1 秒，再移开。
 *   3. 控制台执行：  copy(__probeReport())
 *      —— 没有 copy 就执行 __probeReport() 再手动全选复制。
 *   4. 把复制到的文本发我。
 */
(function () {
  if (window.__probeOn) { window.__probeOn = false; console.log('[probe] 已关闭'); return; }
  window.__probeOn = true;

  var PROPS = ['width', 'height', 'max-width', 'max-height', 'white-space',
    'overflow-x', 'overflow-y', 'position', 'z-index', 'display',
    'padding-top', 'padding-bottom', 'font-size', 'line-height',
    'text-overflow', 'box-sizing'];

  var rec = { chain: [], changes: [], added: [], tableInfo: [], text: '', at: 0 };
  var seen = Object.create(null);
  var cur = null;
  var snaps = [];

  function desc(el) {
    if (!el || !el.tagName) return String(el);
    var s = el.tagName.toLowerCase();
    if (el.id) s += '#' + el.id;
    var c = (typeof el.className === 'string' ? el.className : '').trim();
    if (c) s += '.' + c.split(/\s+/).slice(0, 4).join('.');
    return s;
  }

  function box(el) {
    var r = el.getBoundingClientRect();
    return Math.round(r.width) + 'x' + Math.round(r.height) +
           '@' + Math.round(r.left) + ',' + Math.round(r.top);
  }

  function snap(el) {
    var cs = getComputedStyle(el);
    var o = {};
    for (var i = 0; i < PROPS.length; i++) o[PROPS[i]] = cs.getPropertyValue(PROPS[i]);
    o.__box = box(el);
    o.__inline = el.getAttribute('style') || '';
    return o;
  }

  function push(line) {
    if (seen[line]) return;
    seen[line] = 1;
    if (rec.changes.length < 60) rec.changes.push(line);
  }

  function capture(target) {
    cur = target;
    snaps = [];
    rec.chain = [];
    rec.tableInfo = [];
    rec.changes = [];
    seen = Object.create(null);
    rec.at = performance.now();
    rec.text = (target.innerText || '').slice(0, 50).replace(/\s+/g, ' ');

    // 目标 + 向上 10 层
    var el = target, depth = 0;
    while (el && el.nodeType === 1 && depth < 10) {
      snaps.push({ el: el, snap: snap(el) });
      rec.chain.push(desc(el));
      if (el.tagName === 'TABLE') break;
      el = el.parentElement;
      depth++;
    }

    // 表格维度（tbody/table 高度常在这里暴露“整表变高”）
    var tbl = target.closest('table');
    if (tbl) {
      ['tbody', 'thead', 'table'].forEach(function (tag) {
        var n = tag === 'table' ? tbl : tbl.querySelector(tag);
        if (n) rec.tableInfo.push(tag + ' ' + box(n));
      });
      var tr = target.closest('tr');
      if (tr) rec.tableInfo.push('tr ' + box(tr));
      rec.tableInfo.push('rows ' + tbl.querySelectorAll('tbody tr').length);
    }

    var t0 = performance.now();
    var iv = setInterval(function () {
      if (performance.now() - t0 > 1500 || cur !== target) { clearInterval(iv); return; }
      for (var i = 0; i < snaps.length; i++) {
        var s = snaps[i];
        if (!s.el.isConnected) continue;
        var now = snap(s.el);
        for (var p in s.snap) {
          if (p.indexOf('__') === 0) continue;
          if (now[p] !== s.snap[p]) {
            push('[' + i + '] ' + desc(s.el) + '  ' + p + ': ' + s.snap[p] + ' → ' + now[p]);
          }
        }
        if (now.__box !== s.snap.__box) {
          push('[' + i + '] ' + desc(s.el) + '  [盒] ' + s.snap.__box + ' → ' + now.__box);
        }
        if (now.__inline !== s.snap.__inline) {
          push('[' + i + '] ' + desc(s.el) + '  [内联样式] ' + (now.__inline || '(清空)'));
        }
      }
      // 表格维度变化
      if (tbl) {
        var tr2 = target.closest('tr');
        var pairs = [];
        var tb = tbl.querySelector('tbody');
        if (tb) pairs.push(['tbody', box(tb)]);
        if (tr2) pairs.push(['tr', box(tr2)]);
        pairs.push(['table', box(tbl)]);
        pairs.push(['rows', String(tbl.querySelectorAll('tbody tr').length)]);
        for (var k = 0; k < pairs.length; k++) {
          var key = pairs[k][0] + ' ' + pairs[k][1];
          if (!seen['T:' + key]) { seen['T:' + key] = 1; rec.tableInfo.push(key); }
        }
      }
    }, 50);
  }

  document.addEventListener('pointerover', function (e) {
    if (!window.__probeOn) return;
    if (e.relatedTarget && e.target.contains && e.target.contains(e.relatedTarget)) return;
    capture(e.target);
  }, true);

  // 悬浮期间新插入的节点（浮层型实现）
  var mo = new MutationObserver(function (ms) {
    if (!window.__probeOn || !cur) return;
    ms.forEach(function (m) {
      Array.prototype.forEach.call(m.addedNodes, function (n) {
        if (n.nodeType !== 1 || rec.added.length >= 10) return;
        var r = n.getBoundingClientRect();
        if (r.width < 4 && r.height < 4) return;
        rec.added.push(desc(n) + '  ' + Math.round(r.width) + 'x' + Math.round(r.height) +
          '  pos=' + getComputedStyle(n).position +
          '  z=' + getComputedStyle(n).zIndex);
      });
    });
  });
  (function hook() {
    if (document.body) mo.observe(document.body, { childList: true, subtree: true });
    else setTimeout(hook, 200);
  })();

  window.__probeReport = function () {
    var out = [];
    out.push('===== KD hover probe =====');
    out.push('格内文本: ' + rec.text);
    out.push('');
    out.push('链（0 = 鼠标直接落到的元素，向外递增）:');
    for (var i = 0; i < rec.chain.length; i++) out.push('  ' + i + '  ' + rec.chain[i]);
    out.push('');
    out.push('表格维度（随时间变化才列出）:');
    if (!rec.tableInfo.length) out.push('  (无)');
    for (var j = 0; j < rec.tableInfo.length; j++) out.push('  ' + rec.tableInfo[j]);
    out.push('');
    out.push('变化:');
    if (!rec.changes.length) out.push('  (没有任何几何/样式变化 —— 说明跳变不是靠这些属性)');
    for (var k = 0; k < rec.changes.length; k++) out.push('  ' + rec.changes[k]);
    out.push('');
    out.push('悬浮期间新增节点:');
    if (!rec.added.length) out.push('  (无)');
    for (var n = 0; n < rec.added.length; n++) out.push('  ' + rec.added[n]);
    out.push('===== end =====');
    return out.join('\n');
  };

  console.log('%c[probe] 已开启', 'color:#0a84ff;font-weight:bold');
  console.log('[probe] 现在把鼠标移到会跳的单元格上（停 1 秒），然后执行：  copy(__probeReport())');
})();
