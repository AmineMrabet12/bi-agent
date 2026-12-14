/*! Agent BI embed loader: <div data-agentbi-embed="emb_..."></div><script async src=".../embed.js"></script> */
(function () {
  var script = document.currentScript;
  var base = script && script.src ? new URL(script.src).origin : '';
  var frames = {};

  function mount(el) {
    if (el.getAttribute('data-agentbi-mounted')) return;
    var id = el.getAttribute('data-agentbi-embed') || '';
    if (!/^emb_[A-Za-z0-9_-]{10,64}$/.test(id)) return;
    el.setAttribute('data-agentbi-mounted', '1');
    var iframe = document.createElement('iframe');
    iframe.src = base + '/embed/' + encodeURIComponent(id);
    iframe.title = el.getAttribute('data-title') || 'Dashboard';
    iframe.loading = 'lazy';
    iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    iframe.style.cssText = 'width:100%;border:0;display:block;min-height:320px;height:' +
      (el.getAttribute('data-height') || '900') + 'px;border-radius:12px;background:transparent';
    el.appendChild(iframe);
    frames[id] = (frames[id] || []).concat(iframe);
  }

  window.addEventListener('message', function (e) {
    if (e.origin !== base || !e.data || e.data.type !== 'agentbi:height') return;
    (frames[e.data.id] || []).forEach(function (f) {
      if (f.contentWindow === e.source && e.data.height > 0) f.style.height = e.data.height + 'px';
    });
  });

  function scan() {
    var nodes = document.querySelectorAll('[data-agentbi-embed]');
    for (var i = 0; i < nodes.length; i++) mount(nodes[i]);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scan);
  else scan();
})();
