// طبقة تخزين بسيطة تعتمد على ملفات JSON.
// كافية لتطبيق صغير/متوسط؛ عند الحاجة لتوسّع حقيقي يمكن استبدالها
// بقاعدة بيانات فعلية (SQLite/Postgres) دون تغيير الواجهة العامة للدوال.

const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

// طابور كتابة/قراءة تسلسلي لكل ملف على حدة، يمنع تضارب الكتابة المتزامنة
const locks = new Map();

function withLock(name, fn) {
    const previous = locks.get(name) || Promise.resolve();
    const run = previous.then(fn, fn);
    // نتجاهل أي خطأ سابق حتى لا يوقف السلسلة عن باقي العمليات
    locks.set(name, run.catch(() => {}));
    return run;
}

function filePath(name) {
    return path.join(DATA_DIR, `${name}.json`);
}

function readJSONSync(name, fallback) {
    const fp = filePath(name);
    if (!fs.existsSync(fp)) return fallback;
    try {
        const raw = fs.readFileSync(fp, 'utf8');
        return raw.trim() ? JSON.parse(raw) : fallback;
    } catch (err) {
        console.error(`تعذرت قراءة ${name}.json:`, err.message);
        return fallback;
    }
}

function writeJSONSync(name, data) {
    const fp = filePath(name);
    // كتابة إلى ملف مؤقت ثم استبدال، لتقليل احتمال تلف الملف عند انقطاع مفاجئ
    const tmp = `${fp}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, fp);
}

/** قراءة مجموعة كاملة (مصفوفة) بأمان */
function readCollection(name) {
    return withLock(name, () => readJSONSync(name, []));
}

/** تحديث مجموعة عبر دالة (current) => next، بشكل ذري ضمن نفس القفل */
function updateCollection(name, updater) {
    return withLock(name, () => {
        const current = readJSONSync(name, []);
        const next = updater(current);
        writeJSONSync(name, next);
        return next;
    });
}

module.exports = { readCollection, updateCollection };
