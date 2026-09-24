#!/usr/bin/env bash
# فطنة — يجهّز مقاطع أسئلة سين جيم للرفع.
#
#   scripts/compress-videos.sh <مجلد-المقاطع-الأصلية> [مجلد-الإخراج]
#
# يطلّع لكل مقطع:
#   q-101.mp4   — النسخة المضغوطة، جاهزة للويب
#   q-101.jpg   — صورة الواجهة، تتلقّط تلقائياً باسم الملف نفسه
#
# ولوحة التحكّم تربط الاثنين بالاسم لحالها، فما تحتاج تكتب ولا رابط: خلّ
# عمود video في الجدول فيه «q-101.mp4» واختر مجلد الإخراج هذا.
#
# ── ليش هذي الإعدادات بالذات ──
#
# libx264 مو H.265 ولا AV1: أصغر منه بس كروم على الديسكتوب ما يشغّل HEVC
# بثبات، وAV1 ترميزه بطيء والأجهزة القديمة تختنق. H.264 يشتغل على كل شي.
#
# ٧٢٠p سقف: على شاشة في مجلس، مقطع ١٠ ثواني بـ٧٢٠p ما تفرقه عن ١٠٨٠p —
# وتوفّر نص الحجم.
#
# faststart: تحط فهرس الملف في أوله فالمتصفح يبدأ التشغيل قبل ما ينزّل
# الملف كامل. بدونها شاشة سوداء لين ينزّل كله، في نص اللعبة.
#
# ─────────────────────────────────────────────────────────────

set -euo pipefail

SRC="${1:-}"
OUT="${2:-${SRC%/}-web}"

# الجودة: أعلى رقم = ملف أصغر وجودة أقل. ٢٧ نقطة متّزنة لمقطع قصير.
CRF="${CRF:-27}"
# عرض أقصى. المقطع الأصغر من كذا ما يتكبّر.
WIDTH="${WIDTH:-1280}"
# خلّها 1 لو المقاطع ما تحتاج صوت — تصغّر الملف وتلغي مشكلة التشغيل
# التلقائي من أساسها.
MUTE="${MUTE:-0}"

if [ -z "$SRC" ] || [ ! -d "$SRC" ]; then
  echo "الاستخدام: $0 <مجلد-المقاطع> [مجلد-الإخراج]" >&2
  exit 1
fi

for tool in ffmpeg ffprobe; do
  command -v "$tool" >/dev/null 2>&1 || {
    echo "ناقص $tool. ثبّت ffmpeg أول." >&2
    exit 1
  }
done

mkdir -p "$OUT"

total_before=0
total_after=0
count=0
skipped=0

# -print0 / read -d '': أسماء الملفات فيها مسافات وعربي، والقراءة بالأسطر
# تكسرها عند أول مسافة.
while IFS= read -r -d '' f; do
  base="$(basename "$f")"
  stem="${base%.*}"
  dst="$OUT/$stem.mp4"
  poster="$OUT/$stem.jpg"

  before=$(stat -c%s "$f" 2>/dev/null || stat -f%z "$f")

  # مقطع مشتغل عليه من قبل ما ينعاد — إعادة الترميز تخسّر جودة كل مرة،
  # وتشغيل السكربت مرتين شي طبيعي.
  if [ -f "$dst" ] && [ "$dst" -nt "$f" ]; then
    skipped=$((skipped + 1))
    continue
  fi

  audio=(-c:a aac -b:a 96k -ac 1)
  [ "$MUTE" = "1" ] && audio=(-an)

  ffmpeg -nostdin -loglevel error -y -i "$f" \
    -vf "scale='min($WIDTH,iw)':-2:flags=lanczos,fps=30" \
    -c:v libx264 -preset slow -crf "$CRF" -profile:v high -pix_fmt yuv420p \
    "${audio[@]}" \
    -movflags +faststart \
    "$dst"

  # من الثانية الأولى مو من الصفر: أول إطار في كثير من المقاطع أسود أو
  # فيه تلاشي، وواجهة سوداء ما تفرق عن ما فيه واجهة.
  dur=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$dst" 2>/dev/null || echo 0)
  seek=$(awk -v d="$dur" 'BEGIN { print (d > 2) ? 1 : 0 }')
  ffmpeg -nostdin -loglevel error -y -ss "$seek" -i "$dst" \
    -vframes 1 -vf "scale=640:-2" -q:v 4 "$poster"

  after=$(stat -c%s "$dst" 2>/dev/null || stat -f%z "$dst")
  total_before=$((total_before + before))
  total_after=$((total_after + after))
  count=$((count + 1))

  awk -v n="$base" -v b="$before" -v a="$after" 'BEGIN {
    printf "  %-40s %7.1f م.ب → %6.2f م.ب  (%d%%)\n",
      n, b/1048576, a/1048576, (b > 0 ? 100 - (a * 100 / b) : 0)
  }'
done < <(find "$SRC" -maxdepth 1 -type f \
          \( -iname '*.mp4' -o -iname '*.mov' -o -iname '*.m4v' \
             -o -iname '*.webm' -o -iname '*.avi' -o -iname '*.mkv' \) -print0)

echo
if [ "$count" -eq 0 ] && [ "$skipped" -eq 0 ]; then
  echo "ما فيه مقاطع في «$SRC»."
  exit 0
fi

awk -v c="$count" -v s="$skipped" -v b="$total_before" -v a="$total_after" 'BEGIN {
  printf "خلص: %d مقطع", c
  if (s > 0) printf " (و%d متخطّى، مضغوط من قبل)", s
  if (c > 0) printf " — %.1f م.ب → %.1f م.ب، وفّرنا %d%%",
    b/1048576, a/1048576, (b > 0 ? 100 - (a * 100 / b) : 0)
  printf "\n"
  if (c > 0 && (a / c) > 3145728)
    printf "تنبيه: المتوسط فوق ٣ م.ب للمقطع. جرّب CRF=30 أو MUTE=1.\n"
}'
echo "الإخراج: $OUT"
