#!/usr/bin/env bash
# ============================================================
#  فطنة — add + commit + push
#
#  شغّله من Git Bash داخل مجلد QA:
#      bash push.sh
#
#  يضيف كل شي معلّق في الكود (src, supabase, scripts ...) بالاسم،
#  مو -A: مجلد "Claude outputs" و _incoming فيهم ملفات تجارب ما لها
#  مكان في الريبو.
# ============================================================
set -euo pipefail
cd "$(dirname "$0")"

# ── ١ ── القفل، لو باقي من أمر قديم انقطع
if [ -e .git/index.lock ]; then
  echo "▸ حاذف القفل .git/index.lock"
  rm -f .git/index.lock
fi
git config core.filemode false

# ── ٢ ── الإضافة (اللي موجود منها بس)
paths=()
for p in src supabase scripts public .github index.html vite.config.ts \
         package.json package-lock.json tsconfig.json eslint.config.js \
         .env.example .gitignore README.md DEPLOY.md vercel.json; do
  [ -e "$p" ] && paths+=("$p")
done
git add -- "${paths[@]}"

if git diff --cached --quiet; then
  echo "▸ ما فيه شي جديد ينحفظ. ما سويت شي."
  exit 0
fi

# ── ٣ ── فحص الأسرار
# مفتاح سري (sk_) ما يدخل الريبو أبداً. لو طلع واحد: وقف، وغيّر المفتاح
# من لوحة Moyasar لأنه يُعتبر مكشوف.
if git diff --cached -U0 | grep -E '^\+' | grep -qE 'sk_(live|test)_[A-Za-z0-9]'; then
  echo "✗ فيه مفتاح سري (sk_) في التغييرات. ما راح أرفع."
  git diff --cached -U0 | grep -nE 'sk_(live|test)_' | head -5
  git reset -q
  exit 1
fi

echo "▸ اللي راح ينحفظ:"
git diff --cached --stat | tail -25

# ── ٤ ── الحفظ
git commit -F- <<'MSG'
ترتيب لوحة التحكم + كل المعلّق من العينات والخصم والفيديو والدفع

لوحة التحكم
- شريط التبويبات يثبت فوق وانت تنزل، والتبويب المفتوح ملوّن. على
  الجوال صفين من ثلاثة بدل شريط نصه مخفي.
- الباقات والأكواد وصفحة الألعاب صارت صفوف في قائمة وحدة بدل بطاقة
  لكل عنصر.
- صف الكود يوضح الشروط: الباقات، أقل مبلغ للسلة، الانتهاء، والاستخدام.
- اللعب المجاني والخصم جنب بعض، ومعاينة الخصم ما تطلع إلا إذا فيه خصم.
  كل باقة تبيّن سعرها بعد الخصم.
- السؤال وجوابه: حرف الفئة بدل المربع الفاضي، سهم يلف، أعمدة ثابتة،
  والقسم الفاضي سطر واحد.
- إصلاحات: فورم «فئة جديدة» كان الحقل في عمود وعنوانه في عمود ثاني؛
  بطاقة اللعب المجاني كانت تستخدم توكن لون مو موجود (--line)؛ تقرير
  المقاطع كان بلا تنسيق.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_0142uvdc3QYDofiowhmyUeCs
MSG

# ── ٥ ── الرفع
git push origin main
echo "▸ تم."
