-- ============================================================================
-- 014_free_trial_delivery.sql
--
-- Free First Month Trial + delivery-payment system.
--
-- This migration reconstructs schema that previously existed only in ad-hoc
-- SQL files (supabase/task_a_sql_updates.sql, task_a_sql_corrections.sql) and
-- the implementation docs:
--   docs/toneek_free_trial_delivery_system.md
--   docs/toneek_delivery_link_fix.md
--
-- Safe to run repeatedly: every statement is idempotent, and delivery-fee
-- seeds use ON CONFLICT DO NOTHING so live admin-edited values are preserved.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ----------------------------------------------------------------------------
-- 1. platform_settings — admin-editable key/value settings (delivery fees)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS platform_settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  updated_by UUID REFERENCES profiles(id) DEFAULT NULL
);

ALTER TABLE platform_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins read platform_settings" ON platform_settings;
CREATE POLICY "Admins read platform_settings" ON platform_settings
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND is_admin = TRUE)
  );

DROP POLICY IF EXISTS "Admins update platform_settings" ON platform_settings;
CREATE POLICY "Admins update platform_settings" ON platform_settings
  FOR ALL USING (
    EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND is_admin = TRUE)
  );

-- Seed defaults for fresh environments only. Existing values are never touched.
INSERT INTO platform_settings (key, value) VALUES
  ('delivery_fee_ngn_lagos',         '3500'),
  ('delivery_fee_ngn_outside_lagos', '5500'),
  ('delivery_fee_ngn_international', '8000'),
  ('delivery_fee_gbp_uk',            '5'),
  ('delivery_fee_usd_usa',           '8'),
  ('delivery_fee_eur_europe',        '7'),
  ('delivery_fee_ghs_ghana',         '45')
ON CONFLICT (key) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2. delivery_payment_links — tokenised /pay-delivery links for free trials
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS delivery_payment_links (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  order_id        UUID NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
  token           TEXT UNIQUE NOT NULL,
  delivery_fee    NUMERIC NOT NULL,
  currency        TEXT NOT NULL,
  delivery_region TEXT NOT NULL,
  generated_by    UUID REFERENCES profiles(id),
  used_at         TIMESTAMPTZ DEFAULT NULL,
  expires_at      TIMESTAMPTZ NOT NULL,
  created_at      TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE delivery_payment_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage delivery_payment_links" ON delivery_payment_links;
CREATE POLICY "Admins manage delivery_payment_links" ON delivery_payment_links
  FOR ALL USING (
    EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND is_admin = TRUE)
  );

-- The public payment page looks links up by token through the service role.
-- Do NOT expose a public SELECT policy on this table: it would allow anyone
-- with the anon key to list every token and order id.
DROP POLICY IF EXISTS "Public read delivery_payment_links by token" ON delivery_payment_links;

-- ----------------------------------------------------------------------------
-- 3. orders — free-trial + delivery-fee columns
-- ----------------------------------------------------------------------------
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS formula_cost_waived BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS delivery_fee        NUMERIC DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS delivery_fee_currency TEXT DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS delivery_region     TEXT DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS production_completed_at TIMESTAMPTZ DEFAULT NULL;

-- ----------------------------------------------------------------------------
-- 4. subscriptions — trial tracking
-- ----------------------------------------------------------------------------
ALTER TABLE subscriptions
  ADD COLUMN IF NOT EXISTS is_trial            BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS trial_ends_at       TIMESTAMPTZ DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS first_paid_month_at TIMESTAMPTZ DEFAULT NULL;

-- ----------------------------------------------------------------------------
-- 5. profiles — delivery address collected on /pay-delivery
-- ----------------------------------------------------------------------------
ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS address TEXT DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS city    TEXT DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS state   TEXT DEFAULT NULL;

-- ----------------------------------------------------------------------------
-- 6. communication_logs — delivery-link send log
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS communication_logs (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id      UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  channel      TEXT NOT NULL CHECK (channel IN ('whatsapp', 'email')),
  message_type TEXT NOT NULL,
  sent_at      TIMESTAMPTZ DEFAULT NOW(),
  status       TEXT DEFAULT 'sent'
);

ALTER TABLE communication_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins read communication_logs" ON communication_logs;
CREATE POLICY "Admins read communication_logs" ON communication_logs
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND is_admin = TRUE)
  );

DROP POLICY IF EXISTS "Users read own communication_logs" ON communication_logs;
CREATE POLICY "Users read own communication_logs" ON communication_logs
  FOR SELECT USING (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 7. Constraints updated for free trials
-- ----------------------------------------------------------------------------
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_order_type_check;
ALTER TABLE orders ADD CONSTRAINT orders_order_type_check
  CHECK (order_type IN ('new', 'renewal', 'upgrade', 'free_trial'));

ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_payment_status_check;
ALTER TABLE orders ADD CONSTRAINT orders_payment_status_check
  CHECK (payment_status IN (
    'pending', 'pending_verification', 'pending_delivery_fee',
    'confirmed', 'failed', 'refunded'
  ));

ALTER TABLE subscriptions DROP CONSTRAINT IF EXISTS subscriptions_status_check;
ALTER TABLE subscriptions ADD CONSTRAINT subscriptions_status_check
  CHECK (status IN ('active', 'paused', 'cancelled', 'cancelling', 'pending', 'trial'));

ALTER TABLE profiles DROP CONSTRAINT IF EXISTS profiles_subscription_status_check;
ALTER TABLE profiles ADD CONSTRAINT profiles_subscription_status_check
  CHECK (subscription_status IN (
    'active', 'paused', 'cancelled', 'never', 'legacy_pre_assessment', 'trial'
  ));

-- ----------------------------------------------------------------------------
-- 8. Verification
-- ----------------------------------------------------------------------------
SELECT key, value FROM platform_settings WHERE key LIKE 'delivery_fee_%' ORDER BY key;
