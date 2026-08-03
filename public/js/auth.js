// ============================================================
// المصادقة: تبديل التابات، إرسال نماذج الدخول/التسجيل، تخزين الجلسة
// ============================================================

const AUTH = {
  TOKEN_KEY: 'twasol_token',
  USER_KEY: 'twasol_user',

  getToken(){ return localStorage.getItem(this.TOKEN_KEY); },
  getUser(){
    try{ return JSON.parse(localStorage.getItem(this.USER_KEY) || 'null'); }
    catch{ return null; }
  },
  setSession(token, user){
    localStorage.setItem(this.TOKEN_KEY, token);
    localStorage.setItem(this.USER_KEY, JSON.stringify(user));
  },
  clearSession(){
    localStorage.removeItem(this.TOKEN_KEY);
    localStorage.removeItem(this.USER_KEY);
  }
};

// تبديل تابات دخول/تسجيل
document.querySelectorAll('.auth-tab').forEach(tab=>{
  tab.addEventListener('click', ()=>{
    document.querySelectorAll('.auth-tab').forEach(t=>t.classList.remove('active'));
    document.querySelectorAll('.auth-form').forEach(f=>f.classList.remove('active'));
    tab.classList.add('active');
    document.getElementById(`${tab.dataset.tab}Form`).classList.add('active');
  });
});

async function apiRequest(path, body){
  const res = await fetch(path, {
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body: JSON.stringify(body)
  });
  const data = await res.json().catch(()=>({}));
  if(!res.ok) throw new Error(data.error || 'حدث خطأ غير متوقع');
  return data;
}

document.getElementById('loginForm').addEventListener('submit', async e=>{
  e.preventDefault();
  const errorEl = document.getElementById('loginError');
  errorEl.textContent = '';
  const form = new FormData(e.target);
  try{
    const { token, user } = await apiRequest('/api/login', {
      email: form.get('email'),
      password: form.get('password')
    });
    AUTH.setSession(token, user);
    window.dispatchEvent(new CustomEvent('twasol:authenticated', { detail: { token, user } }));
  }catch(err){
    errorEl.textContent = err.message;
  }
});

document.getElementById('registerForm').addEventListener('submit', async e=>{
  e.preventDefault();
  const errorEl = document.getElementById('registerError');
  errorEl.textContent = '';
  const form = new FormData(e.target);
  try{
    const { token, user } = await apiRequest('/api/register', {
      name: form.get('name'),
      email: form.get('email'),
      password: form.get('password')
    });
    AUTH.setSession(token, user);
    window.dispatchEvent(new CustomEvent('twasol:authenticated', { detail: { token, user } }));
  }catch(err){
    errorEl.textContent = err.message;
  }
});
