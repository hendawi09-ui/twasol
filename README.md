# تواصل — مكالمات صوتية ومرئية

تطبيق ويب لمكالمات صوت/فيديو مباشرة بين مستخدمين مسجّلين، مبني بـ Express + Socket.io + WebRTC.

## التشغيل محلياً

```bash
npm install
cp .env.example .env
# افتح .env وحدّث قيمة JWT_SECRET بمفتاح عشوائي طويل
npm start
```

بعدها افتح `http://localhost:3000` (استخدم `localhost` وليس عنوان IP — الكاميرا/الميكروفون
لا يعملان إلا على `localhost` أو عبر HTTPS، لأنهما "سياق آمن" مطلوب من المتصفح).

## هيكل المشروع

```
server.js            نقطة الدخول: REST API + Socket.io signaling
lib/db.js            تخزين بسيط بملفات JSON (users, callLogs)
public/index.html    الواجهة (شاشة الدخول + التطبيق + شاشة المكالمة)
public/css/style.css التصميم
public/js/auth.js     منطق تسجيل الدخول/الحساب الجديد
public/js/app.js      منطق التطبيق: جهات الاتصال، WebRTC، سجل المكالمات
data/                 يُنشأ تلقائياً عند أول تشغيل (users.json, callLogs.json)
```

## النشر (Hosting)

التطبيق يحتاج سيرفر Node.js شغّال باستمرار (مش استضافة استاتيك)، لأنه يعتمد على
اتصال WebSocket دائم. أبسط خيار مجاني:

**Render.com**
1. ارفع المشروع على GitHub.
2. Render → New → Web Service → اربطه بالـ repo.
3. Build Command: `npm install` — Start Command: `npm start`.
4. في تبويب Environment أضف `JWT_SECRET` بقيمة عشوائية طويلة.
5. Render يوفّر HTTPS تلقائياً، فالكاميرا/الميكروفون هتشتغل بدون أي إعدادات إضافية.

⚠️ ملحوظة مهمة: تخزين البيانات في `data/*.json` يُفقد عند إعادة نشر التطبيق على
معظم الاستضافات المجانية (لأن نظام الملفات غير دائم). للاستخدام الجدي على المدى
الطويل، الخطوة التالية المنطقية هي استبدال `lib/db.js` بقاعدة بيانات حقيقية
(مثل PostgreSQL على Render نفسه، أو MongoDB Atlas) بنفس واجهة الدوال
`readCollection` / `updateCollection`.
