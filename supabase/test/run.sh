#!/usr/bin/env bash
# Applies the migrations + seed to a scratch database and runs the SQL
# behaviour tests. Requires a local Postgres; does not touch Supabase.
#
#   supabase/test/run.sh
#
# Override the connection with PGHOST/PGUSER/etc. as usual.

set -euo pipefail

DB="${SEEN_JEEM_TEST_DB:-seen_jeem_test}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

echo "▸ recreating $DB"
dropdb --if-exists "$DB"
createdb "$DB"

echo "▸ auth stubs"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/test/harness.sql"

for f in "$ROOT"/supabase/migrations/*.sql; do
  echo "▸ $(basename "$f")"
  psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$f"
done

echo "▸ seed.sql"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/seed.sql"

echo "▸ seed.sql again (idempotency check)"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/seed.sql"

echo "▸ tests: board + history"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/test/board.test.sql"

echo "▸ tests: authoring"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/test/authoring.test.sql"

echo "▸ tests: replay"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/test/replay.test.sql"

echo "▸ tests: admin"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/test/admin.test.sql"

echo "▸ tests: images"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/test/images.test.sql"

echo "▸ tests: packages + dashboard"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/test/packages.test.sql"

echo "▸ tests: checkout"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/test/checkout.test.sql"

echo "▸ tests: spending a game"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/test/spend.test.sql"

echo "▸ tests: huroof"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/test/huroof.test.sql"

echo "▸ tests: samples + free play"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/test/samples.test.sql"

echo "▸ tests: sale"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/test/sale.test.sql"

echo "▸ tests: video questions"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/test/video.test.sql"

echo "▸ tests: coupons on packages"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/test/coupon_packages.test.sql"

echo "▸ tests: sales report"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/test/reports.test.sql"

echo "▸ tests: hardening"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/test/hardening.test.sql"

echo "▸ tests: deleting content"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/test/delete.test.sql"

echo "▸ tests: categories with no section"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/test/sections.test.sql"

echo "▸ tests: answer margins"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/test/margin.test.sql"

echo "▸ tests: category brief and sample"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/test/preview.test.sql"

echo "▸ tests: deleting حروف questions"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/test/huroof_delete.test.sql"

echo "▸ tests: question reports"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/test/question_reports.test.sql"

echo "▸ tests: free games"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/test/free_games.test.sql"

echo "▸ tests: mafia lines and cards"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/test/mafia_assets.test.sql"

echo "▸ tests: contact page"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/test/contact.test.sql"

echo "▸ tests: free players"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/test/free_players.test.sql"

echo "▸ tests: the first game is free"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/test/first_game_free.test.sql"

echo "▸ tests: the preview question stays out of paid games"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/test/preview_paid.test.sql"

echo "▸ tests: a mobile number on the account"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/test/profile_phone.test.sql"

echo "▸ tests: deleting an account"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/test/delete_account.test.sql"

echo "▸ tests: security fixes"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/test/security_fixes.test.sql"

echo "▸ tests: active users + free games on the dashboard"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/test/active_users.test.sql"

echo "▸ tests: baskets"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/test/baskets.test.sql"

echo "▸ tests: payment fees and the net"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/test/payment_fees.test.sql"
