const DEFAULTS = {
  enabled: true,
  floatToolbar: true,
  widenProject: true,
  widenScene: true,
  widenHours: true
};

const ids = Object.keys(DEFAULTS);
const CHILD_ROWS = ['rowFloat', 'rowProject', 'rowScene', 'rowHours'];

function syncDisabledState() {
  const enabled = document.getElementById('enabled').checked;
  CHILD_ROWS.forEach((id) => {
    const row = document.getElementById(id);
    if (row) row.classList.toggle('off', !enabled);
  });
}

chrome.storage.sync.get(DEFAULTS, (v) => {
  ids.forEach((k) => {
    const el = document.getElementById(k);
    if (el) el.checked = !!(v && v[k]);
  });
  syncDisabledState();
});

ids.forEach((k) => {
  const el = document.getElementById(k);
  if (!el) return;
  el.addEventListener('change', (e) => {
    chrome.storage.sync.set({ [k]: e.target.checked });
    if (k === 'enabled') syncDisabledState();
  });
});
