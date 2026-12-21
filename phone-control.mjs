import { Adb, AdbDaemonTransport } from '@yume-chan/adb';
import { AdbDaemonWebUsbDeviceManager } from '@yume-chan/adb-daemon-webusb';
import AdbWebCredentialStore from '@yume-chan/adb-credential-web';
import { AdbScrcpyClient, AdbScrcpyOptions3_3_3 } from '@yume-chan/adb-scrcpy';
import { DefaultServerPath, ScrcpyPointerId } from '@yume-chan/scrcpy';
import { BitmapVideoFrameRenderer, WebCodecsVideoDecoder } from '@yume-chan/scrcpy-decoder-webcodecs';
import { ReadableStream, WritableStream } from '@yume-chan/stream-extra';

// Phone video and inputs stay on this device's browser and USB connection.
// No remote relay, device enumeration upload, or auto-connect. Optional text clipboard sharing stays local.
document.addEventListener('DOMContentLoaded', () => {
  const old = document.getElementById('webframe');
  const panel = old?.closest('.panel');
  if (!panel) return;
  const bar = panel.querySelector('.bar'), content = old.parentElement;
  const title = bar.querySelector('h2');
  title.textContent = 'Browser';
  panel.querySelector('.browserbar').style.display = 'none';
  panel.querySelector('#external').style.display = 'none';
  old.hidden = true;
  old.style.display = 'none';
  const empty = document.getElementById('browserEmpty');
  empty.style.display = 'none';
  const foot = panel.querySelector('.browserfoot');
  foot.hidden = true; foot.style.display='none';
  const ui = document.createElement('div');
  ui.id = 'phoneControl';
  ui.style.cssText = 'position:absolute;inset:0;display:grid;grid-template-rows:minmax(0,1fr) auto;gap:2px;padding:3px;overflow:hidden;min-height:0;min-width:0';
  content.append(ui);
  const toolbar = document.createElement('div');
  toolbar.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:3px;flex-wrap:wrap;min-width:0';
  // Connection actions follow the phone screen and navigation controls.
  function button(label, fn) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = label; b.onclick = fn; b.style.cssText='font-size:11px;padding:3px 7px;min-height:24px'; toolbar.append(b); return b;
  }
  const connect = button('Connect USB', openPicker);
  const disconnect = button('Disconnect', () => {if(wirelessFrame){closeWirelessViewer();status.textContent='Wireless viewer closed.';}else void stop('Disconnected.');});
  const check = button('Check support', () => status.textContent = support());

  const wirelessButton=button('Wireless',openWireless);
  const status = document.createElement('div');
  status.setAttribute('role', 'status'); status.style.cssText = 'font-size:10px;line-height:1.25;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;min-width:0';
  new MutationObserver(()=>{status.title=status.textContent||'';}).observe(status,{childList:true,characterData:true,subtree:true});
  // Status is appended at the bottom.
  const view = document.createElement('div');
  view.style.cssText = 'min-height:0;min-width:0;display:flex;align-items:center;justify-content:center;overflow:hidden;position:relative;border-radius:4px;background:#fff;width:100%;height:100%';
  ui.append(view);
  // Fade the actual phone display without blocking its pointer or keyboard input.
  const shadeControl=document.createElement('label');shadeControl.id='browserOverlayControl';
  shadeControl.style.cssText='margin-left:auto;display:flex;align-items:center;gap:5px;font-size:10px;white-space:nowrap;flex-shrink:0';
  shadeControl.title='Adjust phone display transparency. Mouse and keyboard remain active.';
  const shadeLabel=document.createElement('span');shadeLabel.textContent='Transparency';
  const shadeSlider=document.createElement('input');shadeSlider.type='range';shadeSlider.id='browserOverlayOpacity';shadeSlider.min='0';shadeSlider.max='100';shadeSlider.step='1';shadeSlider.value='0';
  shadeSlider.setAttribute('aria-label','Phone display transparency');shadeSlider.style.cssText='width:65px;min-width:0;margin:0;accent-color:#6264a7;padding:0;cursor:pointer';
  const shadeValue=document.createElement('span');shadeValue.style.cssText='min-width:28px;text-align:right;font-variant-numeric:tabular-nums';
  function applyShade(){
    const value=Number(shadeSlider.value),opacity=String(1-value/100);
    deviceFrame.style.opacity=opacity;
    if(wirelessFrame)wirelessFrame.style.opacity=opacity;
    shadeValue.textContent=value+'%';shadeSlider.setAttribute('aria-valuetext',value+' percent transparent');
  }
  shadeControl.append(shadeLabel,shadeSlider,shadeValue);bar.append(shadeControl);
  for(const event of ['pointerdown','mousedown','touchstart','dragstart'])shadeControl.addEventListener(event,e=>e.stopPropagation());
  shadeSlider.addEventListener('input',applyShade);
  shadeValue.textContent='0%';

  const placeholder = document.createElement('div');
  placeholder.style.cssText = 'padding:18px;text-align:center;color:#444;background:#fff;border-radius:5px;font-size:12px;max-width:260px';
  placeholder.textContent = 'Enable USB debugging on your Android phone, connect a data cable, then choose Connect USB and approve the request on your phone.';
  const deviceFrame=document.createElement('div');
  deviceFrame.style.cssText='position:relative;display:flex;align-items:center;justify-content:center;overflow:hidden;background:#fff;max-width:100%;max-height:100%;border-radius:5px';
  const screenStage=document.createElement('div');
  screenStage.id='phoneScreenStage';
  screenStage.style.cssText='display:flex;align-items:center;justify-content:center;flex:none;box-sizing:border-box;min-width:0;min-height:0';
  view.style.display='block';
  view.style.overscrollBehavior='contain';
  // Hide viewport scrollbars without disabling zoomed-screen scrolling.
  view.id='phoneMirrorViewport';
  view.style.scrollbarWidth='none';
  view.style.msOverflowStyle='none';
  const viewportScrollbarStyle=document.createElement('style');
  viewportScrollbarStyle.textContent='#phoneMirrorViewport::-webkit-scrollbar{display:none;width:0;height:0}';
  document.head.append(viewportScrollbarStyle);
  view.append(screenStage);screenStage.append(deviceFrame);deviceFrame.append(placeholder);
  deviceFrame.style.flex='none';deviceFrame.style.maxWidth='none';deviceFrame.style.maxHeight='none';
  let screenRatio=9/19.5,screenZoom='fit';
  const zoomSelect=document.createElement('select');
  zoomSelect.id='phoneDisplayZoom';zoomSelect.setAttribute('aria-label','Phone display zoom');
  zoomSelect.title='Fit shows the entire phone. Width or higher zoom enlarges text. Alt + mouse wheel scrolls the display viewport.';
  zoomSelect.style.cssText='flex:none;font-size:10px;min-width:0;max-width:76px;padding:2px 3px;height:22px;color:inherit;background:var(--surface,#fff)';
  for(const [value,label] of [['fit','Fit'],['width','Width'],['125','125%'],['150','150%'],['200','200%']]){
    const option=document.createElement('option');option.value=value;option.textContent=label;zoomSelect.append(option);
  }
  function fitScreen(){
    const w=view.clientWidth,h=view.clientHeight;if(!w||!h)return;
    const fitted=Math.min(w,h*screenRatio);
    const width=screenZoom==='fit'?fitted:screenZoom==='width'?w:fitted*Number(screenZoom)/100;
    const height=width/screenRatio;
    deviceFrame.style.width=width+'px';deviceFrame.style.height=height+'px';
    screenStage.style.width=Math.max(w,width)+'px';screenStage.style.height=Math.max(h,height)+'px';
  }
  zoomSelect.onchange=()=>{
    screenZoom=zoomSelect.value;view.style.overflow=screenZoom==='fit'?'hidden':'auto';
    fitScreen();view.scrollTop=0;view.scrollLeft=0;
  };
  for(const event of ['click','pointerdown','mousedown','touchstart','keydown'])zoomSelect.addEventListener(event,e=>e.stopPropagation());
  new ResizeObserver(fitScreen).observe(view);fitScreen();
  const nav = document.createElement('div');
  nav.style.cssText = 'display:flex;gap:3px;align-items:center;justify-content:center;flex-wrap:wrap;min-width:0';
  const drawer=document.createElement('details');drawer.id='phoneControlsDrawer';drawer.open=false;
  drawer.style.cssText='min-width:0;max-height:150px;overflow:auto;border-radius:4px';
  const summary=document.createElement('summary');summary.style.cssText='display:flex;align-items:center;gap:6px;cursor:pointer;list-style:none;padding:3px 4px;min-height:23px;box-sizing:border-box;font-size:11px;user-select:none';
  const toggleLabel=document.createElement('span');toggleLabel.textContent='▲ Controls';toggleLabel.style.cssText='white-space:nowrap;font-size:11px;flex-shrink:0';
  drawer.addEventListener('toggle',()=>{toggleLabel.textContent=drawer.open?'▼ Controls':'▲ Controls';fitScreen();});
  summary.append(status,zoomSelect,toggleLabel);drawer.append(summary);
  const drawerBody=document.createElement('div');drawerBody.style.cssText='display:grid;gap:4px;padding:3px 2px 5px';
  const notice=document.createElement('div');notice.textContent='USB · Local control · Approved computers only.';notice.style.cssText='font-size:10px;text-align:center;opacity:.75';
  drawerBody.append(nav,toolbar,notice);drawer.append(drawerBody);ui.append(drawer);
  function navButton(label, fn) {const b=document.createElement('button');b.type='button';b.textContent=label;b.style.cssText='font-size:11px;padding:3px 7px;min-height:24px';b.onclick=()=>void send(fn);nav.append(b);return b;}
  const controls = [
    navButton('Back', c=>key(c,4)),
    navButton('Home', c=>key(c,3)),
    navButton('Recents', c=>key(c,187)),
    navButton('Rotate', c=>c.rotateDevice()),
  ];
  const text = document.createElement('input');
  text.placeholder = 'Type on phone'; text.autocomplete='off';text.style.cssText='min-width:50px;flex:1;max-width:180px;font-size:11px;padding:3px 6px;min-height:24px';
  nav.append(text);
  async function sendTypedText(c,pressEnter=false,session){
    const value=text.value;
    if(value){await c.injectText(value);if(text.value===value)text.value='';}
    if(pressEnter)await pressPhoneEnter(c,session);
  }
  const type=navButton('Send',c=>sendTypedText(c,false));
  text.addEventListener('keydown',e=>{
    if(e.key!=='Enter'||e.isComposing||e.keyCode===229||e.ctrlKey||e.altKey||e.metaKey)return;
    e.preventDefault();e.stopPropagation();
    if(!e.repeat)void send((c,session)=>sendTypedText(c,true,session));
  });
  const setSend=button('Set ChatGPT Send',()=>{
    if(!active?.client?.controller||busy||stopping||!unlocked())return;
    active.sendTargetArmed=!active.sendTargetArmed;
    if(active.sendTargetArmed){drawer.open=false;status.textContent='Setup: click the visible ChatGPT Send arrow once. This will not send a message.';}
    else status.textContent='Send setup canceled.';
  });
  const clearSend=button('Clear Send target',()=>{if(active){active.sendTargets={};active.sendTargetArmed=false;status.textContent='Saved Send positions cleared.';}});
  const clipboardToggle=button('Clipboard: off',()=>{
    const session=active;if(!session?.client?.controller||busy||stopping||!unlocked())return;
    session.clipboardEnabled=!session.clipboardEnabled;
    if(!session.clipboardEnabled)session.pendingClipboard=undefined;
    updateButtons();
    status.textContent=session.clipboardEnabled?'Clipboard on · copy on phone or Ctrl+V on phone screen.':'Clipboard sharing off.';
  });
  const copyPhone=button('Copy phone text',()=>{
    const session=active;if(!clipboardReady(session))return;
    if(session.pendingClipboard===undefined){status.textContent='Copy some text on the phone first.';return;}
    void writePhoneClipboard(session,session.pendingClipboard);
  });
  const pastePhone=button('Paste laptop text',()=>{
    const session=active;if(!clipboardReady(session))return;
    if(!navigator.clipboard?.readText){status.textContent='Clipboard read unavailable. Focus the phone screen and press Ctrl+V.';return;}
    void navigator.clipboard.readText().then(value=>{if(clipboardReady(session)&&value)pasteToPhone(session,value)}).catch(()=>{if(clipboardReady(session))status.textContent='Clipboard permission denied. Focus the phone screen and press Ctrl+V.';});
  });
  clipboardToggle.title='Share text between your phone and this computer over USB. Off by default for each connection.';
  controls.push(text,type,setSend,clearSend,clipboardToggle,copyPhone,pastePhone);
  let active = null, generation = 0, busy = false, inputChain = Promise.resolve(), stopping = false;
  const picker=document.createElement('div');picker.id='phoneDevicePicker';picker.hidden=true;picker.setAttribute('role','dialog');picker.setAttribute('aria-modal','false');
  picker.style.cssText='display:none;position:absolute;z-index:10;left:50%;bottom:8px;transform:translateX(-50%);box-sizing:border-box;width:min(340px,95%);max-height:95%;overflow:auto;padding:12px;border:1px solid #ddd;border-radius:9px;background:#fff;color:#333;box-shadow:0 8px 32px #0002';
  const pickerTitle=document.createElement('h3');pickerTitle.textContent='Connect Android phone';pickerTitle.style.cssText='margin:0 0 8px;font-size:15px';
  picker.setAttribute('aria-label','Connect Android phone');
  const pickerInfo=document.createElement('p');pickerInfo.style.cssText='font-size:12px;line-height:1.4;margin:6px 0;white-space:pre-wrap';
  const deviceList=document.createElement('div');deviceList.style.cssText='display:grid;gap:6px;margin:8px 0;max-height:180px;overflow:auto';
  const pickerActions=document.createElement('div');pickerActions.style.cssText='display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end';
  function pickerButton(label,fn){const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=fn;b.style.cssText='font-size:12px;padding:5px 8px';pickerActions.append(b);return b}
  const refresh=pickerButton('Refresh',()=>void listDevices());
  const authorize=pickerButton('Authorize new phone',()=>void authorizeDevice());
  pickerButton('Cancel',hidePicker);
  const externalBrowser=document.createElement('a');externalBrowser.textContent='Open Workspace in browser';externalBrowser.href=new URL('./',document.baseURI).href;externalBrowser.target='_blank';externalBrowser.rel='noopener noreferrer';externalBrowser.style.cssText='display:inline-block;font-size:12px;margin-top:8px;text-decoration:underline';
  picker.append(pickerTitle,pickerInfo,deviceList,pickerActions,externalBrowser);view.append(picker);
  function hidePicker(){picker.hidden=true;picker.style.display='none';++listing;}
  function showPicker(){picker.hidden=false;picker.style.display='block';}
  picker.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();hidePicker();connect.focus()}});
  let listing=0,authorizing=false;
  async function listDevices(){
    const request=++listing;deviceList.replaceChildren();pickerInfo.textContent=support();
    const manager=AdbDaemonWebUsbDeviceManager.BROWSER;
    const ok=support().startsWith('WebUSB and');
    authorize.disabled=!ok||authorizing;refresh.disabled=!ok;
    if(!ok||!manager){pickerInfo.textContent=support()+'\nThe in-page picker works here, but the host must allow USB. Use the approved standalone browser if available.';return;}
    pickerInfo.textContent='Looking for previously authorized USB phones…';
    try{
      const devices=await manager.getDevices();
      if(request!==listing||picker.hidden||!unlocked())return;
      pickerInfo.textContent=devices.length?'Select an authorized phone to connect.':'No authorized Android phone found in this client. Connect the USB cable, enable USB debugging, and choose Authorize new phone. Teams may not provide a native permission prompt.';
      for(const device of devices){
        const b=document.createElement('button');b.type='button';
        b.textContent=device.raw?.productName||device.name||'Android phone';b.style.cssText='text-align:left;padding:8px;white-space:normal';
        b.onclick=()=>{if(!unlocked()||busy||active||authorizing)return;hidePicker();void start(device)};
        deviceList.append(b)
      }
    }catch(e){if(request===listing&&!picker.hidden)pickerInfo.textContent='Device discovery failed: '+(e?.name||'Error')+'. '+support()}
  }
  function openPicker(){if(!unlocked()||busy||stopping||active)return;if(picker.hidden)showPicker();void listDevices()}
  async function authorizeDevice(){
    if(authorizing||!unlocked()||picker.hidden||!support().startsWith('WebUSB and'))return;
    const manager=AdbDaemonWebUsbDeviceManager.BROWSER;if(!manager)return;
    authorizing=true;authorize.disabled=true;refresh.disabled=true;
    pickerInfo.textContent='Accept the native USB permission prompt. If none appears, Teams may not support USB authorization in this client.';
    const timer=setTimeout(()=>{if(!picker.hidden&&authorizing)pickerInfo.textContent='Still waiting for the browser permission prompt. If Teams does not display one, this HTML page cannot grant USB permission itself. Use an approved browser or contact your administrator.'},8000);
    try{const device=await manager.requestDevice();if(picker.hidden||!unlocked())return;if(device){hidePicker();void start(device)}else{await listDevices()}}
    catch(e){if(!picker.hidden)pickerInfo.textContent='USB authorization failed: '+(e?.name||'Error')+'. The host browser must grant permission. If embedded, check with your administrator or use an approved standalone browser.'}
    finally{clearTimeout(timer);authorizing=false;authorize.disabled=!support().startsWith('WebUSB and');refresh.disabled=authorize.disabled}
  }
  navigator.usb?.addEventListener('connect',()=>{if(!picker.hidden&&!authorizing)void listDevices()});
  navigator.usb?.addEventListener('disconnect',()=>{if(!picker.hidden&&!authorizing)void listDevices()});
  // Website recovery belongs in Workspace Settings, not the phone controls.
  const recoverySection=document.createElement('section');recoverySection.id='workspaceRecovery';
  recoverySection.setAttribute('aria-label','Website recovery');
  recoverySection.style.cssText='border-top:1px solid #ddd;margin:12px 0 10px;padding-top:10px;display:grid;gap:7px';
  const recoveryTitle=document.createElement('h3');recoveryTitle.textContent='Website recovery';recoveryTitle.style.cssText='margin:0;font-size:13px';
  const recoveryHelp=document.createElement('div');recoveryHelp.className='muted';recoveryHelp.style.cssText='font-size:11px;line-height:1.35';recoveryHelp.textContent='Applies only to Workspace in this browser or Teams tab. Saved notes, layout, timer, linked account and USB permissions are kept. Reloading may disconnect live mirroring.';
  const recoveryStatus=document.createElement('div');recoveryStatus.setAttribute('role','status');recoveryStatus.style.cssText='font-size:11px;line-height:1.35;white-space:pre-wrap';
  const resetActions=document.createElement('div');resetActions.className='row wrap';resetActions.style.cssText='display:flex;flex-wrap:wrap;gap:6px';
  const recoveryButtons=[];let recovering=false;
  function recoveryOption(label,description,fn){
    const b=document.createElement('button');b.type='button';b.textContent=label;b.title=description;b.setAttribute('aria-label',label);b.style.cssText='font-size:12px;padding:6px 8px';
    b.onclick=()=>{if(!recovering&&unlocked())void fn()};resetActions.append(b);recoveryButtons.push(b);return b;
  }
  function recoveryBusy(value){recovering=value;for(const b of recoveryButtons)b.disabled=value}
  function reloadFresh(){const u=new URL(location.href);u.searchParams.set('refresh',Date.now().toString(36));location.replace(u.href)}
  async function resetWebsite(clearTemporary){
    recoveryBusy(true);recoveryStatus.textContent='Refreshing the Workspace website…';
    try{
      if(clearTemporary){
        // Preserve persistent notes, preferences, linked account, unlock state and USB authorization.
        for(const name of ['workspace:proof','workspace:diagnostic-probe']){
          try{localStorage.removeItem(name)}catch{}
        }
        try{for(const name of Object.keys(sessionStorage)){
          if(name.startsWith('workspace:')&&!/(notes|tasks|layout|timer|habits|session|unlock|theme)/i.test(name))sessionStorage.removeItem(name)
        }}catch{}
        // Only expire JavaScript-accessible cookies at this app's path. Do not touch origin-wide or other sites' cookies.
        try{
          const path=new URL('./',document.baseURI).pathname;
          if(path!=='/'){
            for(const pair of document.cookie.split(';')){
              const name=pair.split('=')[0].trim();if(!name)continue;
              for(const cookiePath of new Set([path,path.endsWith('/')?path.slice(0,-1):path])){
                document.cookie=name+'=; Max-Age=0; path='+cookiePath+'; Secure; SameSite=Lax';
              }
            }
          }
        }catch{}
        // Cache Storage is separate from the browser's HTTP cache, which a page cannot directly empty.
        try{if(window.caches){
          const scope=new URL('./',document.baseURI);
          for(const name of await caches.keys()){
            const cache=await caches.open(name);
            for(const req of await cache.keys()){
              const url=new URL(req.url);
              if(url.origin===scope.origin&&url.pathname.startsWith(scope.pathname))await cache.delete(req)
            }
          }
        }}catch{}
      }
      recoveryStatus.textContent='Reloading Workspace with a fresh URL…';reloadFresh();
    }catch(e){recoveryStatus.textContent='Reset failed: '+(e?.name||'Error');recoveryBusy(false)}
  }
  recoveryOption('Reload Workspace','Refreshes this website with a new URL. Does not remove saved data or USB permissions.',()=>resetWebsite(false));
  recoveryOption('Clear website data & reload','Clears temporary Workspace storage, app-path cookies and app Cache Storage entries where accessible. Keeps notes, layout, timer, linked account and USB permissions.',()=>resetWebsite(true));
  recoverySection.append(recoveryTitle,recoveryHelp,resetActions,recoveryStatus);
  const settingsDialog=document.getElementById('settings');
  if(settingsDialog){
    const settingsFooter=document.getElementById('closeSettings')?.parentElement;
    if(settingsFooter?.parentElement===settingsDialog)settingsDialog.insertBefore(recoverySection,settingsFooter);
    else settingsDialog.append(recoverySection);
  }
  // Optional phone-hosted HTTPS viewer; no desktop agent or USB permission required.
  // The user supplies an approved viewer URL. It is not saved or sent to Workspace's backend.
  let wirelessFrame=null;
  const wirelessPanel=document.createElement('div');wirelessPanel.hidden=true;
  wirelessPanel.style.cssText='display:none;position:absolute;z-index:11;inset:5px;overflow:auto;background:#fff;color:#333;padding:10px;border:1px solid #ddd;border-radius:6px;box-sizing:border-box';
  const wh=document.createElement('h3');wh.textContent='Wireless phone viewer (experimental)';wh.style.cssText='font-size:14px;margin:0 0 6px';
  const wi=document.createElement('p');wi.textContent='Use an approved HTTPS phone viewer, such as ScrcpyOverWebRTC Standalone. No work-laptop software is needed. The phone must host a password-protected session, and Teams must permit the network connection.';wi.style.cssText='font-size:11px;line-height:1.4';
  const guide=document.createElement('a');guide.href='https://webrtc-phone.com/docs/en/deploy-standalone.html';guide.target='_blank';guide.rel='noopener noreferrer';guide.textContent='Phone setup instructions';guide.style.fontSize='11px';
  const urlField=document.createElement('input');urlField.type='url';urlField.placeholder='https://phone-viewer-address';urlField.setAttribute('aria-label','Approved HTTPS viewer URL');urlField.autocomplete='off';urlField.style.cssText='display:block;width:100%;box-sizing:border-box;margin:8px 0;font-size:12px';
  const ws=document.createElement('p');ws.setAttribute('role','status');ws.style.cssText='font-size:11px;white-space:pre-wrap;line-height:1.35';
  const wa=document.createElement('div');wa.style.cssText='display:flex;gap:5px;flex-wrap:wrap';
  function wb(label,fn){const b=document.createElement('button');b.type='button';b.textContent=label;b.style.cssText='font-size:11px;padding:5px';b.onclick=fn;wa.append(b);return b}
  function hideWireless(){wirelessPanel.hidden=true;wirelessPanel.style.display='none'}
  function openWireless(){if(!unlocked()||active||busy||stopping)return;hidePicker();wirelessPanel.hidden=false;wirelessPanel.style.display='block';ws.textContent='Embedded: '+(parent!==window?'yes':'no')+' · WebRTC: '+(typeof RTCPeerConnection==='function'?'available':'unavailable');}
  function closeWirelessViewer(){wirelessFrame?.remove();wirelessFrame=null;placeholder.hidden=!!active;updateButtons()}
  wb('Open viewer',()=>{
    if(!unlocked()||active||busy||stopping)return;
    let u;try{u=new URL(urlField.value.trim());if(u.protocol!=='https:'||u.username||u.password||u.origin===location.origin)throw Error()}catch{ws.textContent='Enter an approved HTTPS viewer URL without embedded login credentials.';return}
    closeWirelessViewer();const f=document.createElement('iframe');f.title='Phone-hosted wireless viewer';f.referrerPolicy='no-referrer';f.setAttribute('sandbox','allow-scripts allow-same-origin allow-forms');f.style.cssText='position:absolute;inset:0;width:100%;height:100%;border:0;background:#fff';
    wirelessFrame=f;placeholder.hidden=true;f.src=u.href;view.append(f);applyShade();hideWireless();drawer.open=false;status.textContent='Wireless viewer opened · sign in on the viewer if required';updateButtons();
  });
  wb('Test WebRTC',async()=>{
    if(!unlocked())return;
    if(typeof RTCPeerConnection!=='function'){ws.textContent='WebRTC is unavailable in this client.';return}
    const a=new RTCPeerConnection({iceServers:[]}),b=new RTCPeerConnection({iceServers:[]});let timer;
    try{
      ws.textContent='Testing WebRTC inside this frame…';
      a.onicecandidate=e=>{if(e.candidate)b.addIceCandidate(e.candidate).catch(()=>{})};
      b.onicecandidate=e=>{if(e.candidate)a.addIceCandidate(e.candidate).catch(()=>{})};
      const c=a.createDataChannel('workspace-test');const done=new Promise((resolve,reject)=>{b.ondatachannel=e=>{e.channel.onmessage=m=>resolve(m.data)};timer=setTimeout(()=>reject(Error('Connection timed out')),5000)});done.catch(()=>{});
      c.onopen=()=>c.send('ok');await a.setLocalDescription(await a.createOffer());await b.setRemoteDescription(a.localDescription);await b.setLocalDescription(await b.createAnswer());await a.setRemoteDescription(b.localDescription);
      ws.textContent=(await done)==='ok'?'WebRTC data-channel test passed in this frame. Real phone connectivity still depends on network policy and the viewer.':'Unexpected test response.';
    }catch(e){ws.textContent='WebRTC test failed: '+(e?.message||'Error')}finally{clearTimeout(timer);a.close();b.close()}
  });
  wb('Cancel',hideWireless);
  wirelessPanel.append(wh,wi,guide,urlField,wa,ws);view.append(wirelessPanel);
  function support() {
    if (!window.isSecureContext) return 'USB needs a secure browser context.';
    const policy=document.permissionsPolicy||document.featurePolicy;
    try {if(policy && !policy.allowsFeature('usb')) return 'USB is blocked by the embedding host (iframe permissions policy). The host must allow WebUSB before a new device can be authorized.';}catch{}
    if (!navigator.usb || !AdbDaemonWebUsbDeviceManager.BROWSER) return 'WebUSB is not available in this client. Use an approved Chrome/Edge browser.';
    if (!WebCodecsVideoDecoder.isSupported) return 'WebUSB is available, but this client does not provide WebCodecs for screen video.';
    return 'WebUSB and WebCodecs available. Connect your phone and approve the device picker.';
  }
  function updateButtons() {
    connect.disabled=busy||stopping||!!active||!!wirelessFrame;
    wirelessButton.disabled=busy||stopping||!!active;
    disconnect.disabled=stopping||(!busy&&!active&&!wirelessFrame);
    controls.forEach(b=>b.disabled=!active?.client?.controller||busy||stopping);
    zoomSelect.disabled=!active?.client?.controller||busy||stopping;
    clipboardToggle.textContent=active?.clipboardEnabled?'Clipboard: on':'Clipboard: off';
    clipboardToggle.setAttribute('aria-pressed',String(!!active?.clipboardEnabled));
    copyPhone.disabled=pastePhone.disabled=!clipboardReady(active);
  }
  function unlocked(){return !document.body.classList.contains('workspace-locked');}
  async function cleanup(s) {
    if(!s) return;
    try {s.abort?.abort();}catch{}
    try {await s.client?.close();}catch{}
    try {s.decoder?.dispose();}catch{}
    try {await s.adb?.close();}catch{}
    try {if(s.device?.raw?.opened)await s.device.raw.close();}catch{}
    s.pendingClipboard=undefined;s.lastLaptopPaste=undefined;s.clipboardEnabled=false;
    s.canvas?.remove();
  }
  async function stop(message='Disconnected.') {
    ++generation; const s=active; active=null; busy=false; stopping=true;
    inputChain=Promise.resolve(); text.value=''; updateButtons();
    placeholder.hidden=false;screenRatio=9/19.5;screenZoom='fit';zoomSelect.value='fit';view.style.overflow='hidden';fitScreen();
    status.textContent=message;
    await cleanup(s);
    stopping=false;
    if(!active) updateButtons();
  }
  async function start(selectedDevice) {
    if(!unlocked()||busy||stopping||active)return;
    const manager=AdbDaemonWebUsbDeviceManager.BROWSER;
    if(!support().startsWith('WebUSB and')||!manager){status.textContent=support();return;}
    const id=++generation;const s={abort:new AbortController()};active=s;busy=true;
    updateButtons();status.textContent='Connecting to selected Android phone…';
    function current(){if(id!==generation||!unlocked())throw new Error('Connection canceled');}
    try {
      const device=selectedDevice;s.device=device;current();
      if(!device){await stop('No phone selected.');return;}
      status.textContent='Connecting. Unlock the phone and approve USB debugging.';
      const connection=await device.connect();current();
      const transport=await AdbDaemonTransport.authenticate({serial:device.serial,connection,credentialStore:new AdbWebCredentialStore('Workspace Phone Control')});
      s.adb=new Adb(transport);current();
      status.textContent='Starting local screen mirroring…';
      const r=await fetch(new URL('scrcpy-server-v3.3.3',document.baseURI),{signal:s.abort.signal,credentials:'omit'});
      if(!r.ok)throw new Error('Screen server download failed ('+r.status+')');
      const data=new Uint8Array(await r.arrayBuffer());current();
      await AdbScrcpyClient.pushServer(s.adb,new ReadableStream({start(c){c.enqueue(data);c.close();}}),DefaultServerPath);current();
      s.client=await AdbScrcpyClient.start(s.adb,DefaultServerPath,new AdbScrcpyOptions3_3_3({
        video:true,videoCodec:'h264',audio:false,control:true,clipboardAutosync:true,maxSize:2560,maxFps:30,videoBitRate:16000000,stayAwake:false,cleanup:true,logLevel:'warn'
      }));current();
      void s.client.output.pipeTo(new WritableStream({write(){}})).catch(()=>{});
      attachClipboard(s);
      const video=await s.client.videoStream;current();
      const renderer=new BitmapVideoFrameRenderer();
      const decoder=new WebCodecsVideoDecoder({codec:video.metadata.codec,renderer});s.decoder=decoder;
      const canvas=renderer.canvas;s.canvas=canvas;
      canvas.tabIndex=0;canvas.setAttribute('aria-label','Live phone screen');
      canvas.style.cssText='display:block;width:100%;height:100%;max-width:100%;max-height:100%;touch-action:none;outline-offset:-2px;object-fit:contain;image-rendering:auto;background:#fff';
      placeholder.hidden=true;deviceFrame.append(canvas);fitScreen();bindInput(s,canvas);
      busy=false;updateButtons();drawer.open=false;status.textContent='Connected over USB · waiting for video.';
      decoder.sizeChanged(()=>{if(active===s){if(decoder.width&&decoder.height){screenRatio=decoder.width/decoder.height;fitScreen();}status.textContent=decoder.width&&decoder.height?'USB · '+decoder.width+'×'+decoder.height:'USB connected';}});
      void video.stream.pipeTo(decoder.writable,{signal:s.abort.signal}).then(()=>{if(active===s)void stop('Screen stream ended.');}).catch(e=>{if(active===s)void stop('Screen stream stopped: '+(e?.name||'Error'));});
      void s.client.exited.then(()=>{if(active===s)void stop('Phone disconnected or screen server exited.');}).catch(()=>{if(active===s)void stop('Phone connection closed.');});
      void s.adb.disconnected.then(()=>{if(active===s)void stop('USB disconnected.');}).catch(()=>{if(active===s)void stop('USB connection closed.');});
    } catch(e) {
      if(id===generation) {
        const msg=e?.name==='NotFoundError'?'No USB device selected.':e?.name==='SecurityError'?'USB access was denied by the browser or host policy.':('Connection failed: '+String(e?.message||e?.name||'Error').slice(0,220));
        await stop(msg);
      } else await cleanup(s);
    }
  }
  function send(fn){
    const s=active;if(!s?.client?.controller||busy||stopping||!unlocked())return;
    inputChain=inputChain.then(()=>{if(active===s&&unlocked())return fn(s.client.controller,s);}).catch(e=>{if(active===s)status.textContent='Input failed: '+(e?.name||'Error');});
    return inputChain;
  }
  async function key(c, code){await c.injectKeyCode({action:0,keyCode:code,repeat:0,metaState:0});await c.injectKeyCode({action:1,keyCode:code,repeat:0,metaState:0});}
  // User-triggered Enter only. All UI inspection stays on the local USB connection.
  const chatGptPackage='com.openai.chatgpt';
  const focusedWindowCommand="dumpsys window | grep 'mCurrentFocus='";
  function isChatGptWindow(value){const lines=String(value).split('\n').filter(x=>x.includes('mCurrentFocus=')&&!/mCurrentFocus=null/.test(x));return lines.length>0&&lines.every(x=>/\bcom\.openai\.chatgpt\//.test(x));}
  async function phoneContext(session){
    const shell=session?.adb?.subprocess?.shellProtocol;
    if(!shell)return null;
    const result=await shell.spawnWaitText(focusedWindowCommand+"; dumpsys input_method | grep -m 1 'mInputShown='");
    const out=result.stdout||'',ime=/\bmInputShown=(true|false)\b/.exec(out);
    return {shell,chat:isChatGptWindow(out),ime:ime?.[1]??null};
  }
  function findChatGptSend(xml){
    const doc=new DOMParser().parseFromString(xml,'application/xml');
    if(doc.querySelector('parsererror'))return null;
    const targets=new Map();
    for(const node of doc.querySelectorAll('node')){
      if(node.getAttribute('package')!==chatGptPackage)continue;
      const desc=(node.getAttribute('content-desc')||'').trim();
      const label=(node.getAttribute('text')||'').trim();
      const id=(node.getAttribute('resource-id')||'').split('/').pop();
      const sendLabel=/^(send|send message|send prompt|send button|send message button|submit message|send your message)[.!]?$/i;
      if(!sendLabel.test(desc)&&!(sendLabel.test(label)&&/Button$/.test(node.getAttribute('class')||''))&&!/^(send[_-]?(?:message|prompt|button)|(?:message|prompt)[_-]?send)$/i.test(id))continue;
      let target=node;
      while(target?.tagName==='node'&&target.getAttribute('clickable')!=='true')target=target.parentElement;
      if(target?.tagName!=='node'||target.getAttribute('package')!==chatGptPackage||target.getAttribute('enabled')!=='true'||target.getAttribute('visible-to-user')==='false')continue;
      const b=/^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/.exec(target.getAttribute('bounds')||'');
      if(!b)continue;
      const [x1,y1,x2,y2]=b.slice(1).map(Number);
      if(x2<=x1||y2<=y1||x2>10000||y2>10000)continue;
      const point={x:Math.floor((x1+x2)/2),y:Math.floor((y1+y2)/2)};
      targets.set(point.x+','+point.y,point);
    }
    return targets.size===1?[...targets.values()][0]:null;
  }
  function sendLayout(session,context){
    const w=session.decoder?.width,h=session.decoder?.height;
    return w&&h&&context?.ime!==null&&context?.ime!==undefined?w+'x'+h+':'+context.ime:null;
  }
  async function captureSendTarget(c,session,p){
    const context=await phoneContext(session);
    if(active!==session||!unlocked())return;
    const layout=sendLayout(session,context);
    if(!context?.chat||!layout||p.videoWidth!==session.decoder.width||p.videoHeight!==session.decoder.height){
      status.textContent='Setup canceled: open ChatGPT with its Send arrow visible, then try again.';return;
    }
    (session.sendTargets??={})[layout]=p;
    status.textContent='ChatGPT Send target set for this keyboard layout. Press Enter to send.';
  }
  async function pressPhoneEnter(c,session){
    const current=()=>active===session&&!busy&&!stopping&&unlocked();
    if(!current())return;
    let context;
    try{context=await phoneContext(session);}catch{if(current())status.textContent='Enter: could not check foreground app.';return;}
    if(!current())return;
    if(!context){await key(c,66);return;}
    if(!context.chat){await key(c,66);return;}
    const layout=sendLayout(session,context),saved=layout&&session.sendTargets?.[layout];
    if(saved){
      // The user explicitly selected this button position in this app and keyboard layout.
      const fresh=await phoneContext(session);
      if(!current()||!fresh?.chat||sendLayout(session,fresh)!==layout){status.textContent='Send canceled: phone layout changed.';return;}
      await c.injectTouch({...saved,action:0,pointerId:ScrcpyPointerId.Finger,pressure:1,actionButton:0,buttons:0});
      await c.injectTouch({...saved,action:1,pointerId:ScrcpyPointerId.Finger,pressure:0,actionButton:0,buttons:0});
      if(current())status.textContent='ChatGPT Send target tapped.';return;
    }
    try{
      const run=command=>context.shell.spawnWaitText(command);
      const dump=await run("umask 077; d=$(mktemp -d /data/local/tmp/workspace-ui.XXXXXX) || exit 1; trap 'rm -rf \"$d\"' EXIT; timeout 15 uiautomator dump \"$d/window.xml\" >/dev/null && cat \"$d/window.xml\"");
      if(!current())return;
      const p=dump.exitCode===0?findChatGptSend(dump.stdout):null;
      if(!p){status.textContent='Send not detected. Open Controls > Set ChatGPT Send and click its arrow once.';return;}
      const fresh=await phoneContext(session);
      if(!current()||!fresh?.chat){status.textContent='ChatGPT Send canceled; app changed.';return;}
      const result=await run("if "+focusedWindowCommand+" | grep -q 'com\\.openai\\.chatgpt/'; then input tap "+p.x+" "+p.y+"; else exit 2; fi");
      if(current())status.textContent=result.exitCode===0?'ChatGPT Send pressed.':'ChatGPT Send canceled; app changed.';
    }catch{if(current())status.textContent='Send detection unavailable. Use Controls > Set ChatGPT Send.';}
  }
  // Clipboard payloads are never persisted, logged, or sent to a backend.
  function clipboardReady(session){return !!session&&active===session&&!!session.client?.controller&&session.clipboardEnabled===true&&!busy&&!stopping&&unlocked();}
  async function writePhoneClipboard(session,value){
    if(!clipboardReady(session)||typeof value!=='string')return;
    if(!document.hasFocus()||!navigator.clipboard?.writeText){status.textContent='Phone text copied. Focus Workspace and use Controls > Copy phone text.';return;}
    try{
      await navigator.clipboard.writeText(value);
      if(clipboardReady(session))status.textContent='Phone text copied to laptop.';
    }catch{if(clipboardReady(session))status.textContent='Browser blocked clipboard write. Use Controls > Copy phone text.';}
  }
  function receivePhoneClipboard(session,value){
    if(!clipboardReady(session)||typeof value!=='string')return;
    if(value===session.lastLaptopPaste){session.lastLaptopPaste=undefined;return;}
    session.lastLaptopPaste=undefined;
    session.pendingClipboard=value;
    void writePhoneClipboard(session,value);
  }
  function pasteToPhone(session,value){
    if(!clipboardReady(session)||typeof value!=='string'||!value)return;
    // Scrcpy supports text only, with a maximum clipboard payload of 256 KiB less protocol overhead.
    if(new TextEncoder().encode(value).length>250000){status.textContent='Clipboard text too large. Paste a smaller selection.';return;}
    void send(async(c,connected)=>{
      if(connected!==session||!clipboardReady(session))return;
      session.lastLaptopPaste=value;
      try{
        await c.setClipboard({sequence:0n,paste:true,content:value});
        if(clipboardReady(session))status.textContent='Laptop text pasted on phone.';
      }catch(e){session.lastLaptopPaste=undefined;throw e;}
    });
  }
  function attachClipboard(session){
    if(!session.client.clipboard)return;
    // Always drain the stream, even with sharing disabled, to avoid backpressure.
    void session.client.clipboard.pipeTo(new WritableStream({write(value){receivePhoneClipboard(session,value)}}),{signal:session.abort.signal}).catch(()=>{if(clipboardReady(session))status.textContent='Phone clipboard stream unavailable.';});
  }
  // Pan the zoomed mirror first, then forward any remaining wheel movement to Android.
  // Android's internal scroll position is not exposed by the video stream.
  function mirrorWheel(view,event,zoom){
    const unit=event.deltaMode===1?16:event.deltaMode===2?Math.max(1,view.clientHeight):1;
    let x=event.deltaX*unit,y=event.deltaY*unit;
    if(event.shiftKey&&!x&&y){x=y;y=0;}
    if(zoom==='fit')return {x,y};
    const left=view.scrollLeft,top=view.scrollTop;
    const maxX=Math.max(0,view.scrollWidth-view.clientWidth),maxY=Math.max(0,view.scrollHeight-view.clientHeight);
    const clamp=(value,max)=>Math.min(max,Math.max(0,value));
    view.scrollLeft=clamp(left+x,maxX);
    view.scrollTop=clamp(top+y,maxY);
    if(event.altKey)return {x:0,y:0};
    return {x:x-(view.scrollLeft-left),y:y-(view.scrollTop-top)};
  }
  function bindInput(s,canvas){
    let pointer=null;
    function pos(e){
      const rect=canvas.getBoundingClientRect(),w=s.decoder.width,h=s.decoder.height;
      if(!w||!h||!rect.width||!rect.height)return;
      const scale=Math.min(rect.width/w,rect.height/h), rw=w*scale,rh=h*scale;
      const x=Math.round((e.clientX-rect.left-(rect.width-rw)/2)/scale),y=Math.round((e.clientY-rect.top-(rect.height-rh)/2)/scale);
      return {pointerX:Math.max(0,Math.min(w-1,x)),pointerY:Math.max(0,Math.min(h-1,y)),videoWidth:w,videoHeight:h};
    }
    function touch(e,action){
      const p=pos(e);if(!p)return;
      void send(c=>c.injectTouch({...p,action,pointerId:ScrcpyPointerId.Finger,pressure:action===1?0:1,actionButton:0,buttons:0}));
    }
    canvas.addEventListener('pointerdown',e=>{if(e.button!==0||pointer!==null)return;e.preventDefault();canvas.focus();if(s.sendTargetArmed){s.sendTargetArmed=false;const p=pos(e);if(p)void send((c,session)=>captureSendTarget(c,session,p));return;}pointer=e.pointerId;canvas.setPointerCapture(e.pointerId);touch(e,0);});
    canvas.addEventListener('pointermove',e=>{if(pointer!==e.pointerId)return;e.preventDefault();touch(e,2);});
    const release=e=>{if(pointer!==e.pointerId)return;touch(e,1);pointer=null;};
    canvas.addEventListener('pointerup',release);canvas.addEventListener('pointercancel',release);canvas.addEventListener('lostpointercapture',release);
    canvas.addEventListener('wheel',e=>{
      if(e.ctrlKey||e.metaKey)return;
      const p=pos(e);if(!p)return;
      e.preventDefault();
      const {x,y}=mirrorWheel(view,e,screenZoom);
      const cap=v=>Math.max(-1,Math.min(1,v));
      if(Math.abs(x)>0.99||Math.abs(y)>0.99)void send(c=>c.injectScroll({...p,scrollX:cap(-x/100),scrollY:cap(-y/100),buttons:0}));
    },{passive:false});
    canvas.addEventListener('paste',e=>{
      if(!clipboardReady(s))return;
      const value=e.clipboardData?.getData('text/plain');
      if(typeof value==='string'&&value){e.preventDefault();e.stopPropagation();pasteToPhone(s,value);}
    });
    canvas.addEventListener('keydown',e=>{
      if((e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&!e.isComposing&&clipboardReady(s)&&e.key.toLowerCase()==='c'){
        e.preventDefault();if(!e.repeat)void send(c=>key(c,278));return;
      }
      // Do not cancel Ctrl+V: the browser's native paste event supplies the authorized clipboard text.
      if(e.ctrlKey||e.altKey||e.metaKey||e.isComposing)return;if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();if(!e.repeat)void send(pressPhoneEnter);return;}const codes={Backspace:67,Enter:66,Escape:4,ArrowUp:19,ArrowDown:20,ArrowLeft:21,ArrowRight:22,Delete:112};if(codes[e.key]){e.preventDefault();void send(c=>key(c,codes[e.key]));}else if(e.key.length===1){e.preventDefault();void send(c=>c.injectText(e.key));}});
  }
  new MutationObserver(()=>{if(!unlocked()){hideWireless();if(wirelessFrame)closeWirelessViewer();if(!picker.hidden)hidePicker();if(active||busy)void stop('Workspace locked. Phone disconnected.');}}).observe(document.body,{attributes:true,attributeFilter:['class']});
  window.addEventListener('pagehide',()=>{if(wirelessFrame)closeWirelessViewer();if(active||busy)void stop();});
  status.textContent=support();updateButtons();
});
