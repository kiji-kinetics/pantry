-- Regional database patch: the plan that a shop pays at Stripe (BIL-01). A new
-- empty table, so this patch changes no shop. Apply to each regional database
-- before the release.
CREATE TABLE IF NOT EXISTS organisation_plan_subscription (
  organisation_id TEXT PRIMARY KEY REFERENCES organisation (organisation_id),
  stripe_subscription_id TEXT NOT NULL CHECK (stripe_subscription_id LIKE 'sub_%'),
  subscription_created_at INTEGER NOT NULL CHECK (subscription_created_at > 0),
  plan_id TEXT NOT NULL CHECK (plan_id IN ('starter', 'growth', 'pro')),
  payment_state TEXT NOT NULL CHECK (payment_state IN ('active', 'past_due', 'canceled')),
  period_end INTEGER NOT NULL CHECK (period_end > 0),
  renews INTEGER NOT NULL CHECK (renews IN (0, 1)),
  started_by_user_id TEXT NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;
