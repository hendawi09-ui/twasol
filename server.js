require('dotenv').config();

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { readCollection, updateCollection } = require('./lib/db');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: process.env.CORS_ORIGIN || '*' } });

const JWT_SECRET = process.env.JWT_SECRET || (() => {
    console.warn('⚠️  تحذير: لم يتم ضبط JWT_SECRET في .env — سيتم استخدام مفتاح مؤقت (غير آمن للإنتاج، وستُلغى كل الجلسات عند إعادة التشغيل).');
    return crypto.randomBytes(32).toString('hex');
})();
const TOKEN_TTL = '30d';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ---------------------------------------------------------------------------
// أدوات مساعدة
// ---------------------------------------------------------------------------

function publicUser(u) {
    return { id: u.id, name: u.name, email: u.email };
}

function signToken(user) {
    return jwt.sign({ sub: user.id }, JWT_SECRET, { expiresIn: TOKEN_TTL });
}

function authMiddleware(req, res, next) {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'يلزم تسجيل الدخول' });
    try {
        req.userId = jwt.verify(token, JWT_SECRET).sub;
        next();
    } catch {
        return res.status(401).json({ error: 'انتهت الجلسة، سجّل الدخول من جديد' });
    }
}

// ---------------------------------------------------------------------------
// مسارات المصادقة
// ---------------------------------------------------------------------------

app.post('/api/register', async (req, res) => {
    const { name, email, password } = req.body || {};
    const cleanName = typeof name === 'string' ? name.trim().slice(0, 40) : '';
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';

    if (!cleanName) return res.status(400).json({ error: 'الاسم مطلوب' });
    if (!EMAIL_RE.test(cleanEmail)) return res.status(400).json({ error: 'البريد الإلكتروني غير صالح' });
    if (typeof password !== 'string' || password.length < 6) {
        return res.status(400).json({ error: 'كلمة المرور يجب ألا تقل عن 6 أحرف' });
    }

    const users = await readCollection('users');
    if (users.some(u => u.email === cleanEmail)) {
        return res.status(409).json({ error: 'هذا البريد الإلكتروني مسجّل بالفعل' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const user = {
        id: crypto.randomUUID(),
        name: cleanName,
        email: cleanEmail,
        passwordHash,
        createdAt: new Date().toISOString()
    };
    await updateCollection('users', list => [...list, user]);

    res.status(201).json({ token: signToken(user), user: publicUser(user) });
});

app.post('/api/login', async (req, res) => {
    const { email, password } = req.body || {};
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';

    const users = await readCollection('users');
    const user = users.find(u => u.email === cleanEmail);
    // رسالة موحدة سواء كان الإيميل غير موجود أو كلمة المرور غلط، لعدم كشف وجود الحساب من عدمه
    const genericError = () => res.status(401).json({ error: 'البريد الإلكتروني أو كلمة المرور غير صحيحة' });

    if (!user) return genericError();
    const ok = await bcrypt.compare(password || '', user.passwordHash);
    if (!ok) return genericError();

    res.json({ token: signToken(user), user: publicUser(user) });
});

app.get('/api/me', authMiddleware, async (req, res) => {
    const users = await readCollection('users');
    const user = users.find(u => u.id === req.userId);
    if (!user) return res.status(404).json({ error: 'المستخدم غير موجود' });
    res.json({ user: publicUser(user) });
});

app.get('/api/call-history', authMiddleware, async (req, res) => {
    const logs = await readCollection('callLogs');
    const mine = logs
        .filter(l => l.userId === req.userId)
        .sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt))
        .slice(0, 50);
    res.json({ history: mine });
});

// أي مسار غير معروف يرجّع الواجهة (Single Page App)
app.use((req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ---------------------------------------------------------------------------
// Socket.io: التحقق من الهوية قبل قبول أي اتصال
// ---------------------------------------------------------------------------

io.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error('unauthorized'));
    try {
        socket.userId = jwt.verify(token, JWT_SECRET).sub;
        next();
    } catch {
        next(new Error('unauthorized'));
    }
});

const onlineUsers = new Map();  // socketId -> { id, name, email }
const activeCalls = new Map();  // callId -> بيانات المكالمة الجارية

function broadcastUserList() {
    const list = [...onlineUsers.entries()].map(([socketId, u]) => ({
        socketId,
        id: u.id,
        name: u.name
    }));
    io.emit('user-list', list);
}

async function logCallPair(call, status, endedAt) {
    const duration = call.connectedAt ? Math.max(0, Math.round((endedAt - call.connectedAt) / 1000)) : 0;
    const base = {
        type: call.type,
        status,          // completed | missed | rejected
        startedAt: new Date(call.startedAt).toISOString(),
        duration
    };
    await updateCollection('callLogs', list => ([
        ...list,
        { id: crypto.randomUUID(), userId: call.callerId, otherName: call.calleeName, direction: 'outgoing', ...base },
        { id: crypto.randomUUID(), userId: call.calleeId, otherName: call.callerName, direction: 'incoming', ...base }
    ]));
}

io.on('connection', async (socket) => {
    const users = await readCollection('users');
    const dbUser = users.find(u => u.id === socket.userId);
    if (!dbUser) { socket.disconnect(true); return; }

    onlineUsers.set(socket.id, { id: dbUser.id, name: dbUser.name, email: dbUser.email });
    broadcastUserList();

    async function finalizeCall(callId, status) {
        const call = activeCalls.get(callId);
        if (!call) return;
        activeCalls.delete(callId);
        await logCallPair(call, status, Date.now());
    }

    socket.on('call-request', ({ to, offer, type }) => {
        const target = onlineUsers.get(to);
        const me = onlineUsers.get(socket.id);
        if (!target || !me || to === socket.id) return;

        const callId = crypto.randomUUID();
        activeCalls.set(callId, {
            callerSocketId: socket.id,
            calleeSocketId: to,
            callerId: me.id,
            callerName: me.name,
            calleeId: target.id,
            calleeName: target.name,
            type: type === 'audio' ? 'audio' : 'video',
            startedAt: Date.now(),
            connectedAt: null
        });

        socket.to(to).emit('call-request', { from: socket.id, name: me.name, offer, type, callId });
    });

    socket.on('answer', ({ to, answer, callId }) => {
        const call = activeCalls.get(callId);
        if (!call) return;
        call.connectedAt = Date.now();
        socket.to(to).emit('answer', { from: socket.id, answer, callId });
    });

    socket.on('candidate', ({ to, candidate }) => {
        if (!onlineUsers.has(to)) return;
        socket.to(to).emit('candidate', { from: socket.id, candidate });
    });

    socket.on('reject-call', async ({ to, callId }) => {
        socket.to(to).emit('reject-call', { callId });
        await finalizeCall(callId, 'rejected');
    });

    socket.on('end-call', async ({ to, callId }) => {
        const call = activeCalls.get(callId);
        socket.to(to).emit('end-call', { callId });
        await finalizeCall(callId, call?.connectedAt ? 'completed' : 'missed');
    });

    socket.on('disconnect', async () => {
        onlineUsers.delete(socket.id);
        broadcastUserList();

        for (const [callId, call] of activeCalls.entries()) {
            if (call.callerSocketId === socket.id || call.calleeSocketId === socket.id) {
                const otherSocketId = call.callerSocketId === socket.id ? call.calleeSocketId : call.callerSocketId;
                io.to(otherSocketId).emit('end-call', { callId });
                await finalizeCall(callId, call.connectedAt ? 'completed' : 'missed');
            }
        }
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
    console.log('✅ الخادم يعمل!');
    console.log(`📍 محلي: http://localhost:${PORT}`);
});
