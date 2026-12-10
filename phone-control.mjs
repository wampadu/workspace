import { Adb, AdbDaemonTransport } from '@yume-chan/adb';
import { AdbDaemonWebUsbDeviceManager } from '@yume-chan/adb-daemon-webusb';
import AdbWebCredentialStore from '@yume-chan/adb-credential-web';
import { AdbScrcpyClient, AdbScrcpyOptions3_3_3 } from '@yume-chan/adb-scrcpy';
import { DefaultServerPath, ScrcpyPointerId } from '@yume-chan/scrcpy';
import { BitmapVideoFrameRenderer, WebCodecsVideoDecoder } from '@yume-chan/scrcpy-decoder-webcodecs';
import { ReadableStream, WritableStream } from '@yume-chan/stream-extra';

// Phone video and inputs stay on this device's browser and USB connection.
// No remote relay, device enumeration upload, clipboard synchronization, or auto-connect.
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
  const disconnect = button('Disconnect', () => void stop('Disconnected.'));
  const check = button('Check support', () => status.textContent = support());
  const reset = button('Reset', openRecovery); reset.id='phoneReset';
  const tango = document.createElement('a');
  tango.href = 'https://app.tangoapp.dev/'; tango.target = '_blank'; tango.rel = 'noopener noreferrer';
  tango.textContent = 'Wireless'; tango.style.fontSize='11px'; toolbar.append(tango);
  const status = document.createElement('div');
  status.setAttribute('role', 'status'); status.style.cssText = 'font-size:10px;line-height:1.25;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;min-width:0';
  new MutationObserver(()=>{status.title=status.textContent||'';}).observe(status,{childList:true,characterData:true,subtree:true});
  // Status is appended at the bottom.
  const view = document.createElement('div');
  view.style.cssText = 'min-height:0;min-width:0;display:flex;align-items:center;justify-content:center;overflow:hidden;position:relative;border-radius:4px;background:#fff;width:100%;height:100%';
  ui.append(view);
  const placeholder = document.createElement('div');
  placeholder.style.cssText = 'padding:18px;text-align:center;color:#444;background:#fff;border-radius:5px;font-size:12px;max-width:260px';
  placeholder.textContent = 'Enable USB debugging on your Android phone, connect a data cable, then choose Connect USB and approve the request on your phone.';
  const deviceFrame=document.createElement('div');
  deviceFrame.style.cssText='position:relative;display:flex;align-items:center;justify-content:center;overflow:hidden;background:#fff;max-width:100%;max-height:100%;border-radius:5px';
  view.append(deviceFrame); deviceFrame.append(placeholder);
  let screenRatio=9/19.5;
  function fitScreen(){const w=view.clientWidth,h=view.clientHeight;if(!w||!h)return;const width=Math.min(w,h*screenRatio);deviceFrame.style.width=width+'px';deviceFrame.style.height=(width/screenRatio)+'px';}
  new ResizeObserver(fitScreen).observe(view); fitScreen();
  const nav = document.createElement('div');
  nav.style.cssText = 'display:flex;gap:3px;align-items:center;justify-content:center;flex-wrap:wrap;min-width:0';
  const drawer=document.createElement('details');drawer.id='phoneControlsDrawer';drawer.open=false;
  drawer.style.cssText='min-width:0;max-height:150px;overflow:auto;border-radius:4px';
  const summary=document.createElement('summary');summary.style.cssText='display:flex;align-items:center;gap:6px;cursor:pointer;list-style:none;padding:3px 4px;min-height:23px;box-sizing:border-box;font-size:11px;user-select:none';
  const toggleLabel=document.createElement('span');toggleLabel.textContent='▲ Controls';toggleLabel.style.cssText='white-space:nowrap;font-size:11px;flex-shrink:0';
  drawer.addEventListener('toggle',()=>{toggleLabel.textContent=drawer.open?'▼ Controls':'▲ Controls';fitScreen();});
  summary.append(status,toggleLabel);drawer.append(summary);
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
  const type = navButton('Send', async c=>{const value=text.value;if(value){await c.injectText(value);text.value='';}});
  text.addEventListener('keydown', e=>{if(e.key==='Enter'){e.preventDefault();type.click();}});
  controls.push(text,type);
  let active = null, generation = 0, busy = false, inputChain = Promise.resolve(), stopping = false;
  const picker=document.createElement('dialog');picker.id='phoneDevicePicker';
  picker.style.cssText='width:min(340px,90vw);max-width:90vw;padding:14px;border:1px solid #ddd;border-radius:9px;background:#fff;color:#333;box-shadow:0 8px 32px #0002';
  const pickerTitle=document.createElement('h3');pickerTitle.textContent='Connect Android phone';pickerTitle.style.cssText='margin:0 0 8px;font-size:15px';
  picker.setAttribute('aria-label','Connect Android phone');
  const pickerInfo=document.createElement('p');pickerInfo.style.cssText='font-size:12px;line-height:1.4;margin:6px 0;white-space:pre-wrap';
  const deviceList=document.createElement('div');deviceList.style.cssText='display:grid;gap:6px;margin:8px 0;max-height:180px;overflow:auto';
  const pickerActions=document.createElement('div');pickerActions.style.cssText='display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end';
  function pickerButton(label,fn){const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=fn;b.style.cssText='font-size:12px;padding:5px 8px';pickerActions.append(b);return b}
  const refresh=pickerButton('Refresh',()=>void listDevices());
  const authorize=pickerButton('Authorize new phone',()=>void authorizeDevice());
  pickerButton('Cancel',()=>picker.close());
  picker.append(pickerTitle,pickerInfo,deviceList,pickerActions);panel.append(picker);
  let listing=0,authorizing=false;
  async function listDevices(){
    const request=++listing;deviceList.replaceChildren();pickerInfo.textContent=support();
    const manager=AdbDaemonWebUsbDeviceManager.BROWSER;
    const ok=support().startsWith('WebUSB and');
    authorize.disabled=!ok||authorizing;refresh.disabled=!ok;
    if(!ok||!manager)return;
    pickerInfo.textContent='Looking for previously authorized USB phones…';
    try{
      const devices=await manager.getDevices();
      if(request!==listing||!picker.open||!unlocked())return;
      pickerInfo.textContent=devices.length?'Select an authorized phone to connect.':'No authorized Android phone found in this client. Connect the USB cable, enable USB debugging, and choose Authorize new phone. Teams may not provide a native permission prompt.';
      for(const device of devices){
        const b=document.createElement('button');b.type='button';
        b.textContent=device.raw?.productName||device.name||'Android phone';b.style.cssText='text-align:left;padding:8px;white-space:normal';
        b.onclick=()=>{if(!unlocked()||busy||active||authorizing)return;picker.close();void start(device)};
        deviceList.append(b)
      }
    }catch(e){if(request===listing&&picker.open)pickerInfo.textContent='Device discovery failed: '+(e?.name||'Error')+'. '+support()}
  }
  function openPicker(){if(!unlocked()||busy||stopping||active)return;if(!picker.open)picker.showModal();void listDevices()}
  async function authorizeDevice(){
    if(authorizing||!unlocked()||!picker.open||!support().startsWith('WebUSB and'))return;
    const manager=AdbDaemonWebUsbDeviceManager.BROWSER;if(!manager)return;
    authorizing=true;authorize.disabled=true;refresh.disabled=true;
    pickerInfo.textContent='Accept the native USB permission prompt. If none appears, Teams may not support USB authorization in this client.';
    const timer=setTimeout(()=>{if(picker.open&&authorizing)pickerInfo.textContent='Still waiting for the browser permission prompt. If Teams does not display one, this HTML page cannot grant USB permission itself. Use an approved browser or contact your administrator.'},8000);
    try{const device=await manager.requestDevice();if(!picker.open||!unlocked())return;if(device){picker.close();void start(device)}else{await listDevices()}}
    catch(e){if(picker.open)pickerInfo.textContent='USB authorization failed: '+(e?.name||'Error')+'. The host browser must grant permission.'}
    finally{clearTimeout(timer);authorizing=false;authorize.disabled=!support().startsWith('WebUSB and');refresh.disabled=authorize.disabled}
  }
  navigator.usb?.addEventListener('connect',()=>{if(picker.open&&!authorizing)void listDevices()});
  navigator.usb?.addEventListener('disconnect',()=>{if(picker.open&&!authorizing)void listDevices()});
  const resetDialog=document.createElement('dialog');resetDialog.id='workspaceRecovery';
  resetDialog.setAttribute('aria-label','Reset connection');
  resetDialog.style.cssText='width:min(370px,90vw);max-width:90vw;max-height:80vh;overflow:auto;padding:14px;border:1px solid #ddd;border-radius:9px;background:#fff;color:#333;box-shadow:0 8px 32px #0002';
  const recoveryTitle=document.createElement('h3');recoveryTitle.textContent='Reset & troubleshoot';recoveryTitle.style.cssText='margin:0 0 8px;font-size:15px';
  const recoveryStatus=document.createElement('p');recoveryStatus.setAttribute('role','status');recoveryStatus.style.cssText='font-size:11px;line-height:1.35;white-space:pre-wrap';
  const resetActions=document.createElement('div');resetActions.style.cssText='display:grid;gap:8px';
  const recoveryButtons=[];let recovering=false;
  function recoveryOption(label,description,fn){
    const wrap=document.createElement('div');wrap.style.cssText='display:grid;gap:3px';
    const b=document.createElement('button');b.type='button';b.textContent=label;b.style.cssText='padding:7px 8px;text-align:left;font-size:12px';
    const desc=document.createElement('div');desc.textContent=description;desc.style.cssText='font-size:11px;color:#555;line-height:1.3';
    b.onclick=()=>{if(!recovering&&unlocked())void fn()};wrap.append(b,desc);resetActions.append(wrap);recoveryButtons.push(b);return b;
  }
  function recoveryBusy(value){recovering=value;for(const b of recoveryButtons)b.disabled=value}
  function reloadFresh(){const u=new URL(location.href);u.searchParams.set('refresh',Date.now().toString(36));location.replace(u.href)}
  async function closePhoneForRecovery(){
    if(picker.open)picker.close();++listing;
    await Promise.race([stop('Resetting phone connection…'),new Promise(resolve=>setTimeout(resolve,2500))]);
  }
  async function resetConnection(clearTemporary){
    recoveryBusy(true);recoveryStatus.textContent='Closing the phone session…';
    try{
      await closePhoneForRecovery();
      if(clearTemporary){
        // Keep durable notes, layout, timer, linked account and ADB keys.
        for(const name of ['workspace:proof','workspace:diagnostic-probe']){
          try{localStorage.removeItem(name)}catch{}
        }
        try{for(const name of Object.keys(sessionStorage)){if(name.startsWith('workspace:')&&!/(notes|tasks|layout|timer|habits|session|unlock)/i.test(name))sessionStorage.removeItem(name)}}catch{}
        // Only remove cached responses for this Workspace path, never other sites.
        try{if(window.caches){const scope=new URL('./',document.baseURI);for(const name of await caches.keys()){const cache=await caches.open(name);for(const req of await cache.keys()){const url=new URL(req.url);if(url.origin===scope.origin&&url.pathname.startsWith(scope.pathname))await cache.delete(req)}}}}catch{}
      }
      recoveryStatus.textContent='Reloading Workspace…';reloadFresh();
    }catch(e){recoveryStatus.textContent='Reset failed: '+(e?.name||'Error');recoveryBusy(false)}
  }
  recoveryOption('Reset phone session & reload','Recommended first. Disconnects USB, releases the screen session and reloads with a fresh URL. Keeps notes, layout and linked accounts.',()=>resetConnection(false));
  recoveryOption('Clear temporary data & reload','Clears Workspace temporary storage and any Workspace Cache Storage entries. Keeps saved notes, layout, sign-in and USB authorization.',()=>resetConnection(true));
  recoveryOption('Forget USB permissions','Revokes this browser’s authorized Android USB devices where supported. You must authorize the phone again; Teams may not show the permission prompt.',async()=>{
    if(!navigator.usb||!AdbDaemonWebUsbDeviceManager.BROWSER){recoveryStatus.textContent='USB permissions are unavailable in this host.';return}
    if(!confirm('Forget the authorized Android USB devices in this browser? You will need to authorize them again.'))return;
    recoveryBusy(true);try{
      await closePhoneForRecovery();
      const devices=await AdbDaemonWebUsbDeviceManager.BROWSER.getDevices();let count=0,failed=0;
      for(const device of devices){try{if(typeof device.raw?.forget==='function'){await device.raw.forget();count++}else failed++}catch{failed++}}
      recoveryStatus.textContent='Forgot '+count+' authorized Android device(s).'+(failed?' '+failed+' could not be cleared by this host.':'')+' Reauthorize in an approved browser if needed.';
      status.textContent=recoveryStatus.textContent;
    }catch(e){recoveryStatus.textContent='Could not clear USB permissions: '+(e?.name||'Error')}
    finally{recoveryBusy(false)}
  });
  recoveryOption('Retry Workspace sign-in','Rechecks the existing Gmail and settings sync session without deleting it.',()=>{
    const b=document.getElementById('retryWorkspaceConnection');if(!b){recoveryStatus.textContent='Sign-in retry unavailable.';return}resetDialog.close();b.click();
  });
  recoveryOption('Relink this device','Removes this device’s saved Workspace sign-in only, using the existing confirmation. Requires linking again.',()=>{
    const b=document.getElementById('relinkWorkspaceDevice');if(!b){recoveryStatus.textContent='Relink unavailable.';return}resetDialog.close();b.click();
  });
  const closeRecovery=document.createElement('button');closeRecovery.type='button';closeRecovery.textContent='Close';closeRecovery.style.cssText='margin-top:10px;padding:5px 10px;font-size:12px';closeRecovery.onclick=()=>resetDialog.close();
  resetDialog.append(recoveryTitle,resetActions,recoveryStatus,closeRecovery);panel.append(resetDialog);
  function openRecovery(){if(!unlocked()||recovering)return;recoveryStatus.textContent=support();if(!resetDialog.open)resetDialog.showModal()}
  function support() {
    if (!window.isSecureContext) return 'USB needs a secure browser context.';
    const policy=document.permissionsPolicy||document.featurePolicy;
    try {if(policy && !policy.allowsFeature('usb')) return 'USB is not permitted by the host frame. Use an approved browser or ask your administrator.';}catch{}
    if (!navigator.usb || !AdbDaemonWebUsbDeviceManager.BROWSER) return 'WebUSB is not available in this client. Use an approved Chrome/Edge browser.';
    if (!WebCodecsVideoDecoder.isSupported) return 'WebUSB is available, but this client does not provide WebCodecs for screen video.';
    return 'WebUSB and WebCodecs available. Connect your phone and approve the device picker.';
  }
  function updateButtons() {
    connect.disabled=busy||stopping||!!active;
    disconnect.disabled=stopping||(!busy&&!active);
    controls.forEach(b=>b.disabled=!active?.client?.controller||busy||stopping);
  }
  function unlocked(){return !document.body.classList.contains('workspace-locked');}
  async function cleanup(s) {
    if(!s) return;
    try {s.abort?.abort();}catch{}
    try {await s.client?.close();}catch{}
    try {s.decoder?.dispose();}catch{}
    try {await s.adb?.close();}catch{}
    try {if(s.device?.raw?.opened)await s.device.raw.close();}catch{}
    s.canvas?.remove();
  }
  async function stop(message='Disconnected.') {
    ++generation; const s=active; active=null; busy=false; stopping=true;
    inputChain=Promise.resolve(); text.value=''; updateButtons();
    placeholder.hidden=false; screenRatio=9/19.5;fitScreen();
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
        video:true,videoCodec:'h264',audio:false,control:true,clipboardAutosync:false,maxSize:1080,maxFps:30,videoBitRate:4000000,stayAwake:false,cleanup:true,logLevel:'warn'
      }));current();
      void s.client.output.pipeTo(new WritableStream({write(){}})).catch(()=>{});
      const video=await s.client.videoStream;current();
      const renderer=new BitmapVideoFrameRenderer();
      const decoder=new WebCodecsVideoDecoder({codec:video.metadata.codec,renderer});s.decoder=decoder;
      const canvas=renderer.canvas;s.canvas=canvas;
      canvas.tabIndex=0;canvas.setAttribute('aria-label','Live phone screen');
      canvas.style.cssText='display:block;width:100%;height:100%;max-width:100%;max-height:100%;touch-action:none;outline-offset:-2px;object-fit:contain;background:#fff';
      placeholder.hidden=true;deviceFrame.append(canvas);fitScreen();bindInput(s,canvas);
      busy=false;updateButtons();drawer.open=false;status.textContent='Connected over USB · waiting for video.';
      decoder.sizeChanged(()=>{if(active===s){if(decoder.width&&decoder.height){screenRatio=decoder.width/decoder.height;fitScreen();}status.textContent='USB connected';}});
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
    inputChain=inputChain.then(()=>{if(active===s&&unlocked())return fn(s.client.controller);}).catch(e=>{if(active===s)status.textContent='Input failed: '+(e?.name||'Error');});
    return inputChain;
  }
  async function key(c, code){await c.injectKeyCode({action:0,keyCode:code,repeat:0,metaState:0});await c.injectKeyCode({action:1,keyCode:code,repeat:0,metaState:0});}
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
    canvas.addEventListener('pointerdown',e=>{if(e.button!==0||pointer!==null)return;e.preventDefault();canvas.focus();pointer=e.pointerId;canvas.setPointerCapture(e.pointerId);touch(e,0);});
    canvas.addEventListener('pointermove',e=>{if(pointer!==e.pointerId)return;e.preventDefault();touch(e,2);});
    const release=e=>{if(pointer!==e.pointerId)return;touch(e,1);pointer=null;};
    canvas.addEventListener('pointerup',release);canvas.addEventListener('pointercancel',release);canvas.addEventListener('lostpointercapture',release);
    canvas.addEventListener('wheel',e=>{const p=pos(e);if(!p)return;e.preventDefault();const cap=x=>Math.max(-1,Math.min(1,x));void send(c=>c.injectScroll({...p,scrollX:cap(-e.deltaX/100),scrollY:cap(-e.deltaY/100),buttons:0}));},{passive:false});
    canvas.addEventListener('keydown',e=>{if(e.ctrlKey||e.altKey||e.metaKey||e.isComposing)return;const codes={Backspace:67,Enter:66,Escape:4,ArrowUp:19,ArrowDown:20,ArrowLeft:21,ArrowRight:22,Delete:112};if(codes[e.key]){e.preventDefault();void send(c=>key(c,codes[e.key]));}else if(e.key.length===1){e.preventDefault();void send(c=>c.injectText(e.key));}});
  }
  new MutationObserver(()=>{if(!unlocked()){if(resetDialog.open)resetDialog.close();if(picker.open)picker.close();if(active||busy)void stop('Workspace locked. Phone disconnected.');}}).observe(document.body,{attributes:true,attributeFilter:['class']});
  window.addEventListener('pagehide',()=>{if(active||busy)void stop();});
  status.textContent=support();updateButtons();
});
