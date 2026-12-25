(()=> {
  const notes = document.getElementById('taskInput')?.closest('.panel');
  if (!notes) return;
  const bar = notes.querySelector('.bar'), heading = bar?.querySelector('h2'), body = notes.querySelector('.notes-body');
  if (!bar || !heading || !body) return;
  const source = 'https://wampadu.github.io/life-tracker/';
  const pref = 'workspace:notesPanelMode';
  const originalHeading = heading.innerHTML;
  const clear = notes.querySelector('#clearDone');
  const frame = document.createElement('iframe');
  frame.id = 'lifeTrackerFrame';
  frame.title = 'Tracker';
  frame.setAttribute('allow','clipboard-read; clipboard-write');
  const host = document.createElement('div');
  host.className='life-tracker-frame-host';
  host.hidden=true;
  host.append(frame);
  notes.append(host);
  const controls=document.createElement('div');
  controls.className='life-tracker-panel-controls';
  const toggle=document.createElement('button');
  toggle.type='button';
  const open=document.createElement('a');
  open.href=source;open.target='_blank';open.rel='noopener noreferrer';
  open.textContent='↗';open.title='Open full Life Tracker';open.setAttribute('aria-label','Open full Life Tracker');
  controls.append(toggle,open);bar.append(controls);
  const css=document.createElement('style');
  css.textContent=`
   .life-tracker-frame-host{display:flex;flex:1 1 0;min-height:0;min-width:0;overflow:hidden;background:#f3f6f2}
   .life-tracker-frame-host[hidden],.panel.life-tracker-mode>.notes-body,.panel.life-tracker-mode #clearDone,.life-tracker-panel-controls a[hidden]{display:none!important}
   #lifeTrackerFrame{display:block;border:0;width:100%;height:100%;min-width:0;min-height:0;flex:1 1 auto;background:#f3f6f2}
   .life-tracker-panel-controls{display:flex;align-items:center;gap:5px;margin-left:auto;flex-shrink:0}
   .life-tracker-panel-controls button,.life-tracker-panel-controls a{white-space:nowrap;font-size:11px;padding:3px 5px}
   .panel.life-tracker-mode{min-width:0;overflow:hidden;display:flex;flex-direction:column}
   .panel.life-tracker-mode>.bar h2{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
   body.workspace-locked .life-tracker-frame-host{visibility:hidden}
   @media(max-width:730px){.grid:not(.free-layout) .panel.life-tracker-mode{height:clamp(360px,72dvh,800px);min-height:360px}}
  `;
  document.head.append(css);
  let mode='tracker';try{mode=localStorage.getItem(pref)==='notes'?'notes':'tracker'}catch{}
  function render(){
    const active=mode==='tracker';
    notes.classList.toggle('life-tracker-mode',active);
    heading.innerHTML=active?`<img src="${source}icons/journey-64.png" width="18" height="18" alt="" style="border-radius:5px;vertical-align:middle;margin-right:4px"> Tracker`:originalHeading;
    toggle.textContent=active?'Notes':'Tracker';
    toggle.title=active?'Show your saved notes':'Show Life Tracker';
    open.hidden=!active;
    host.hidden=!active;
    if(active && !frame.hasAttribute('src')&&!document.body.classList.contains('workspace-locked'))frame.src=source+'?embed=workspace&load='+Date.now();
  }
  function refreshTracker(){
    if(mode!=='tracker'||document.hidden||document.body.classList.contains('workspace-locked')||!frame.hasAttribute('src'))return;
    frame.contentWindow?.postMessage({type:'workspace:tracker-refresh'},new URL(source).origin);
  }
  frame.addEventListener('load',refreshTracker);
  window.addEventListener('focus',refreshTracker);
  window.addEventListener('online',refreshTracker);
  window.addEventListener('pageshow',refreshTracker);
  document.addEventListener('visibilitychange',refreshTracker);
  toggle.addEventListener('click',()=>{mode=mode==='tracker'?'notes':'tracker';try{localStorage.setItem(pref,mode)}catch{}render();refreshTracker()});
  new MutationObserver(()=>{if(mode==='tracker'&&!frame.hasAttribute('src')&&!document.body.classList.contains('workspace-locked'))render()}).observe(document.body,{attributes:true,attributeFilter:['class']});
  render();
})();