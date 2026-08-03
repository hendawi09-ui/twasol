// ============================================================
// تطبيق تواصل: الاتصال بالسوكيت، عرض جهات الاتصال، إدارة المكالمات
// ============================================================

const els = {
  authScreen: document.getElementById('authScreen'),
  mainShell: document.getElementById('mainShell'),
  navUserName: document.getElementById('navUserName'),
  settingsName: document.getElementById('settingsName'),
  settingsEmail: document.getElementById('settingsEmail'),
  contactsList: document.getElementById('contactsList'),
  onlineCount: document.getElementById('onlineCount'),
  callHistoryList: document.getElementById('callHistoryList'),

  callScreen: document.getElementById('callScreen'),
  callerName: document.getElementById('callerName'),
  callStatus: document.getElementById('callStatus'),
  callAvatar: document.getElementById('callAvatar'),
  videoWrap: document.getElementById('videoWrap'),
  remoteVideo: document.getElementById('remoteVideo'),
  localVideo: document.getElementById('localVideo'),
  callControls: document.getElementById('callControls'),
  incomingControls: document.getElementById('incomingControls'),
  muteBtn: document.getElementById('muteBtn'),
  cameraBtn: document.getElementById('cameraBtn'),
  toast: document.getElementById('toast')
};

let socket = null;
let localStream = null, peerConnection = null;
let currentCall = null; // { callId, targetSocketId, type, isIncoming, offer? }
let inCall = false;
let pendingCandidates = [];
const rtcConfig = { iceServers:[{ urls:'stun:stun.l.google.com:19302' }] };

function showToast(msg){
  els.toast.textContent = msg;
  els.toast.classList.add('show');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(()=>els.toast.classList.remove('show'), 3000);
}

// ---------------------------------------------------------------
// بدء التطبيق بعد المصادقة
// ---------------------------------------------------------------
function bootApp(user){
  els.authScreen.classList.add('hidden');
  els.mainShell.classList.remove('hidden');
  els.navUserName.textContent = user.name;
  els.settingsName.textContent = user.name;
  els.settingsEmail.textContent = user.email;

  connectSocket();
  loadCallHistory();
}

function connectSocket(){
  socket = io({ auth:{ token: AUTH.getToken() } });

  socket.on('connect_error', ()=>{
    showToast('تعذر الاتصال بالخادم، تحقق من الجلسة');
  });

  socket.on('user-list', renderContacts);
  socket.on('call-request', handleIncomingCall);
  socket.on('answer', handleAnswer);
  socket.on('candidate', handleRemoteCandidate);
  socket.on('reject-call', ({ callId })=>{
    if(currentCall?.callId === callId){
      showToast('تم رفض المكالمة ❌');
      teardownCall();
    }
  });
  socket.on('end-call', ({ callId })=>{
    if(currentCall?.callId === callId) teardownCall();
  });
}

// ---------------------------------------------------------------
// عرض جهات الاتصال (آمن من XSS: بناء عبر DOM لا innerHTML مع بيانات خارجية)
// ---------------------------------------------------------------
function renderContacts(list){
  const others = list.filter(u => u.socketId !== socket.id);
  els.onlineCount.textContent = others.length;
  els.contactsList.innerHTML = '';

  if(others.length === 0){
    const p = document.createElement('p');
    p.className = 'empty-state';
    p.textContent = 'لا يوجد مستخدمون متصلون حالياً';
    els.contactsList.appendChild(p);
    return;
  }

  others.forEach(user=>{
    const item = document.createElement('div');
    item.className = 'contact-item';

    const info = document.createElement('div');
    info.className = 'contact-info';
    const avatar = document.createElement('div');
    avatar.className = 'avatar';
    avatar.textContent = (user.name || '?').charAt(0);
    const name = document.createElement('span');
    name.className = 'contact-name';
    name.textContent = user.name;
    info.append(avatar, name);

    const btns = document.createElement('div');
    btns.className = 'call-buttons';
    const audioBtn = document.createElement('button');
    audioBtn.className = 'icon-btn icon-call';
    audioBtn.textContent = '📞';
    audioBtn.disabled = inCall;
    audioBtn.addEventListener('click', ()=>startCall(user.socketId, user.name, 'audio'));
    const videoBtn = document.createElement('button');
    videoBtn.className = 'icon-btn icon-video';
    videoBtn.textContent = '📹';
    videoBtn.disabled = inCall;
    videoBtn.addEventListener('click', ()=>startCall(user.socketId, user.name, 'video'));
    btns.append(audioBtn, videoBtn);

    item.append(info, btns);
    els.contactsList.appendChild(item);
  });
}

// ---------------------------------------------------------------
// إدارة اتصال WebRTC
// ---------------------------------------------------------------
function setupPeerConnection(targetSocketId){
  peerConnection = new RTCPeerConnection(rtcConfig);

  peerConnection.ontrack = e=>{
    els.remoteVideo.srcObject = e.streams[0];
    els.videoWrap.classList.remove('hidden');
    const p = els.remoteVideo.play();
    if(p) p.catch(()=>{});
  };
  peerConnection.onicecandidate = e=>{
    if(e.candidate) socket.emit('candidate', { to: targetSocketId, candidate: e.candidate });
  };
}

async function startCall(targetSocketId, name, type){
  if(inCall){ showToast('أنت بالفعل في مكالمة'); return; }
  inCall = true;
  currentCall = { targetSocketId, type, isIncoming:false };

  openCallScreen(name, type, 'جاري الاتصال...');
  els.callControls.classList.remove('hidden');
  els.incomingControls.classList.add('hidden');

  try{
    localStream = await navigator.mediaDevices.getUserMedia({ audio:true, video: type==='video' });
  }catch{
    showToast('تعذر الوصول إلى الكاميرا/الميكروفون');
    teardownCall();
    return;
  }
  els.localVideo.srcObject = localStream;
  if(type==='video') els.videoWrap.classList.remove('hidden');
  resetToggles();

  setupPeerConnection(targetSocketId);
  localStream.getTracks().forEach(t=>peerConnection.addTrack(t, localStream));

  const offer = await peerConnection.createOffer();
  await peerConnection.setLocalDescription(offer);
  socket.emit('call-request', { to: targetSocketId, offer, type });
}

function handleIncomingCall({ from, name, offer, type, callId }){
  if(inCall){
    socket.emit('reject-call', { to: from, callId });
    return;
  }
  currentCall = { callId, targetSocketId: from, type, isIncoming:true, offer };
  openCallScreen(name, type, 'مكالمة واردة... اضغط قبول أو رفض');
  els.callControls.classList.add('hidden');
  els.incomingControls.classList.remove('hidden');
}

els.incomingControls.querySelector('#acceptBtn').addEventListener('click', acceptCall);
els.incomingControls.querySelector('#rejectBtn').addEventListener('click', rejectCall);
els.callControls.querySelector('#endCallBtn').addEventListener('click', hangUp);
els.muteBtn.addEventListener('click', toggleMute);
els.cameraBtn.addEventListener('click', toggleCamera);

async function acceptCall(){
  if(!currentCall) return;
  inCall = true;
  els.incomingControls.classList.add('hidden');
  els.callControls.classList.remove('hidden');
  els.callStatus.textContent = 'جاري الاتصال...';

  try{
    localStream = await navigator.mediaDevices.getUserMedia({ audio:true, video: currentCall.type==='video' });
  }catch{
    showToast('تعذر الوصول إلى الكاميرا/الميكروفون');
    rejectCall();
    return;
  }
  els.localVideo.srcObject = localStream;
  if(currentCall.type==='video') els.videoWrap.classList.remove('hidden');
  resetToggles();

  setupPeerConnection(currentCall.targetSocketId);
  localStream.getTracks().forEach(t=>peerConnection.addTrack(t, localStream));

  await peerConnection.setRemoteDescription(new RTCSessionDescription(currentCall.offer));
  await flushPendingCandidates();

  const answer = await peerConnection.createAnswer();
  await peerConnection.setLocalDescription(answer);
  socket.emit('answer', { to: currentCall.targetSocketId, answer, callId: currentCall.callId });
  els.callStatus.textContent = 'متصل ✅';
}

function rejectCall(){
  if(currentCall) socket.emit('reject-call', { to: currentCall.targetSocketId, callId: currentCall.callId });
  teardownCall();
}

function hangUp(){
  if(currentCall) socket.emit('end-call', { to: currentCall.targetSocketId, callId: currentCall.callId });
  teardownCall();
}

async function handleAnswer({ answer }){
  if(!peerConnection) return;
  await peerConnection.setRemoteDescription(new RTCSessionDescription(answer));
  await flushPendingCandidates();
  els.callStatus.textContent = 'متصل ✅';
}

async function handleRemoteCandidate({ from, candidate }){
  if(!currentCall || from !== currentCall.targetSocketId) return;
  if(!peerConnection || !peerConnection.remoteDescription || !peerConnection.remoteDescription.type){
    pendingCandidates.push(candidate);
    return;
  }
  try{ await peerConnection.addIceCandidate(new RTCIceCandidate(candidate)); }
  catch(e){ console.warn('تعذر إضافة candidate:', e); }
}

async function flushPendingCandidates(){
  for(const c of pendingCandidates){
    try{ await peerConnection.addIceCandidate(new RTCIceCandidate(c)); }catch(e){}
  }
  pendingCandidates = [];
}

// ---------------------------------------------------------------
// عناصر واجهة المكالمة
// ---------------------------------------------------------------
function openCallScreen(name, type, status){
  els.callerName.textContent = name;
  els.callStatus.textContent = status;
  els.callAvatar.textContent = (name || '?').charAt(0);
  els.callScreen.classList.add('active');
  if(type !== 'video') els.videoWrap.classList.add('hidden');
}

function resetToggles(){
  els.muteBtn.textContent = '🎤';
  els.muteBtn.classList.remove('toggled-off');
  els.cameraBtn.textContent = '📷';
  els.cameraBtn.classList.remove('toggled-off');
}

function toggleMute(){
  if(!localStream) return;
  const track = localStream.getAudioTracks()[0];
  if(!track) return;
  track.enabled = !track.enabled;
  els.muteBtn.textContent = track.enabled ? '🎤' : '🔇';
  els.muteBtn.classList.toggle('toggled-off', !track.enabled);
}

function toggleCamera(){
  if(!localStream) return;
  const track = localStream.getVideoTracks()[0];
  if(!track) return;
  track.enabled = !track.enabled;
  els.cameraBtn.textContent = track.enabled ? '📷' : '🚫';
  els.cameraBtn.classList.toggle('toggled-off', !track.enabled);
}

function teardownCall(){
  localStream?.getTracks().forEach(t=>t.stop());
  if(peerConnection){
    peerConnection.ontrack = null;
    peerConnection.onicecandidate = null;
    peerConnection.close();
  }
  peerConnection = null;
  localStream = null;
  pendingCandidates = [];
  els.remoteVideo.srcObject = null;
  els.localVideo.srcObject = null;
  els.callScreen.classList.remove('active');
  els.callControls.classList.add('hidden');
  els.incomingControls.classList.add('hidden');
  els.videoWrap.classList.add('hidden');
  currentCall = null;
  inCall = false;
  loadCallHistory();
}

// ---------------------------------------------------------------
// سجل المكالمات
// ---------------------------------------------------------------
async function loadCallHistory(){
  try{
    const res = await fetch('/api/call-history', {
      headers:{ Authorization: `Bearer ${AUTH.getToken()}` }
    });
    if(!res.ok) throw new Error();
    const { history } = await res.json();
    renderCallHistory(history);
  }catch{
    els.callHistoryList.innerHTML = '';
    const p = document.createElement('p');
    p.className = 'empty-state';
    p.textContent = 'تعذر تحميل سجل المكالمات';
    els.callHistoryList.appendChild(p);
  }
}

const STATUS_LABEL = { completed:'منتهية', missed:'فائتة', rejected:'مرفوضة' };
function formatDuration(sec){
  if(!sec) return '0:00';
  const m = Math.floor(sec/60), s = sec%60;
  return `${m}:${String(s).padStart(2,'0')}`;
}

function renderCallHistory(history){
  els.callHistoryList.innerHTML = '';
  if(!history.length){
    const p = document.createElement('p');
    p.className = 'empty-state';
    p.textContent = 'لا يوجد مكالمات سابقة بعد';
    els.callHistoryList.appendChild(p);
    return;
  }

  history.forEach(entry=>{
    const item = document.createElement('div');
    item.className = 'history-item';

    const left = document.createElement('div');
    left.className = 'history-left';

    const icon = document.createElement('span');
    icon.className = 'history-icon';
    icon.textContent = entry.type === 'video' ? '📹' : '📞';

    const textWrap = document.createElement('div');
    const name = document.createElement('div');
    name.className = 'history-name';
    name.textContent = `${entry.direction === 'outgoing' ? 'إلى' : 'من'} ${entry.otherName}`;
    const meta = document.createElement('div');
    meta.className = 'history-meta';
    const date = new Date(entry.startedAt);
    meta.textContent = `${date.toLocaleString('ar-EG', { dateStyle:'medium', timeStyle:'short' })} · ${formatDuration(entry.duration)}`;
    textWrap.append(name, meta);

    left.append(icon, textWrap);

    const status = document.createElement('span');
    status.className = `history-status status-${entry.status}`;
    status.textContent = STATUS_LABEL[entry.status] || entry.status;

    item.append(left, status);
    els.callHistoryList.appendChild(item);
  });
}

// ---------------------------------------------------------------
// التنقل بين الصفحات + تسجيل الخروج
// ---------------------------------------------------------------
document.querySelectorAll('.nav-link').forEach(link=>{
  link.addEventListener('click', e=>{
    e.preventDefault();
    document.querySelectorAll('.nav-link').forEach(l=>l.classList.remove('active'));
    document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
    link.classList.add('active');
    document.getElementById(`page-${link.dataset.page}`).classList.add('active');
    if(link.dataset.page === 'calls') loadCallHistory();
  });
});

document.getElementById('logoutBtn').addEventListener('click', ()=>{
  socket?.disconnect();
  AUTH.clearSession();
  location.reload();
});

// ---------------------------------------------------------------
// نقطة الدخول
// ---------------------------------------------------------------
window.addEventListener('twasol:authenticated', e=> bootApp(e.detail.user));

(function init(){
  const token = AUTH.getToken();
  const user = AUTH.getUser();
  if(token && user) bootApp(user);
})();
