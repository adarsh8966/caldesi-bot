-- Indian Cal AI — Full Schema (v4)
-- Run this against your Supabase project via the SQL editor.

-- ── Extensions ────────────────────────────────────────────────────────────────
create extension if not exists "uuid-ossp";

-- ── profiles ─────────────────────────────────────────────────────────────────
create table if not exists profiles (
  id                          uuid primary key default gen_random_uuid(),
  whatsapp_number             text unique not null,
  name                        text,
  age                         int,
  weight_kg                   float,
  height_cm                   float,
  gender                      text check (gender in ('male', 'female', 'other')),
  activity_level              text check (activity_level in ('sedentary', 'light', 'moderate', 'active')),
  goal                        text check (goal in ('lose', 'maintain', 'gain')),
  daily_calorie_target        int,
  protein_target_g            int,
  calorie_target_manual_override boolean default false,
  referral_source             text,
  referral_converted          boolean default false,
  dpdp_consent_at             timestamptz,
  onboarding_complete         boolean default false,
  -- v4
  diet_preference             text check (diet_preference in ('standard','vegetarian','vegan','jain','high_protein','intermittent_fasting')),
  eating_window_start         time,
  eating_window_end           time,
  current_streak              int default 0,
  longest_streak              int default 0,
  last_logged_date            date,
  total_xp                    int default 0,
  current_level               int default 0,
  festival_notifications      boolean default true,
  created_at                  timestamptz default now()
);

-- ── conversation_state ────────────────────────────────────────────────────────
create table if not exists conversation_state (
  whatsapp_number         text primary key references profiles(whatsapp_number) on delete cascade,
  current_step            text default 'onboarding_consent',
  -- Valid steps: onboarding_consent | onboarding_name | onboarding_goal |
  --   onboarding_weight | onboarding_height | onboarding_activity | onboarding_diet |
  --   onboarding_diet_window | active | editing_log | updating_weight | updating_goal |
  --   updating_activity | updating_name | updating_calories_manual | updating_diet |
  --   settings_menu | recipe_portions | recipe_ingredients | recipe_confirm |
  --   template_confirm | trial_expired | subscribed
  pending_log             jsonb,
  pending_log_created_at  timestamptz,
  pending_edit_idx        int,
  pending_template        jsonb,
  recipe_context          jsonb,
  last_message_at         timestamptz default now(),
  last_message_sent_at    timestamptz,
  outbound_count_today    int default 0,
  outbound_reset_date     date
);

-- ── recipes (must exist before food_logs because food_logs references it) ─────
create table if not exists recipes (
  id               uuid primary key default gen_random_uuid(),
  whatsapp_number  text references profiles(whatsapp_number) on delete cascade,
  name             text not null,
  ingredients      jsonb,
  total_kcal       float,
  total_protein    float,
  total_carbs      float,
  total_fat        float,
  servings         int,
  per_serving_kcal float,
  created_at       timestamptz default now()
);

-- ── food_logs ─────────────────────────────────────────────────────────────────
create table if not exists food_logs (
  id                  uuid primary key default gen_random_uuid(),
  whatsapp_number     text references profiles(whatsapp_number) on delete cascade,
  logged_at           timestamptz default now(),
  meal_type           text check (meal_type in ('breakfast', 'lunch', 'dinner', 'snack')),
  raw_input           text,
  input_type          text check (input_type in ('text', 'image')),
  image_url           text,
  food_items          jsonb,
  total_calories      float,
  total_protein       float,
  total_carbs         float,
  total_fat           float,
  ai_confidence       text check (ai_confidence in ('high', 'medium', 'low')),
  user_confirmed      boolean default false,
  user_corrected      boolean default false,
  edit_count          int default 0,
  items_removed       int default 0,
  items_added         int default 0,
  corrected_food_items jsonb,
  -- v4
  cooking_fat_added   boolean default false,
  cooking_fat_kcal    int default 0,
  occasion_day        boolean default false,
  xp_awarded          int default 0,
  xp_events           jsonb,
  recipe_id           uuid references recipes(id)
);

create index if not exists idx_food_logs_number_at on food_logs (whatsapp_number, logged_at desc);

-- ── weight_history ────────────────────────────────────────────────────────────
create table if not exists weight_history (
  id              uuid primary key default gen_random_uuid(),
  whatsapp_number text references profiles(whatsapp_number) on delete cascade,
  weight_kg       float not null,
  logged_at       timestamptz default now()
);

-- ── subscriptions ─────────────────────────────────────────────────────────────
create table if not exists subscriptions (
  whatsapp_number          text primary key references profiles(whatsapp_number) on delete cascade,
  status                   text check (status in ('trial', 'active', 'expired', 'cancelled')),
  plan                     text check (plan in ('monthly', 'quarterly', 'yearly')),
  trial_start_at           timestamptz default now(),
  trial_ends_at            timestamptz,
  current_period_ends_at   timestamptz,
  razorpay_payment_id      text,
  razorpay_subscription_id text,
  payment_link_sent_at     timestamptz,
  payment_link_url         text
);

-- ── daily_logs ────────────────────────────────────────────────────────────────
create table if not exists daily_logs (
  whatsapp_number text references profiles(whatsapp_number) on delete cascade,
  log_date        date,
  total_calories  float default 0,
  total_protein   float default 0,
  total_carbs     float default 0,
  total_fat       float default 0,
  water_ml        float default 0,
  water_breakdown jsonb,
  daily_xp        int default 0,
  xp_events       jsonb,
  primary key (whatsapp_number, log_date)
);

-- ── meal_templates ────────────────────────────────────────────────────────────
create table if not exists meal_templates (
  id              uuid primary key default gen_random_uuid(),
  whatsapp_number text references profiles(whatsapp_number) on delete cascade,
  name            text not null,
  meals           jsonb not null,
  total_calories  float,
  created_at      timestamptz default now()
);

-- ── user_quick_presets ────────────────────────────────────────────────────────
create table if not exists user_quick_presets (
  id              uuid primary key default gen_random_uuid(),
  whatsapp_number text references profiles(whatsapp_number) on delete cascade,
  food_name       text not null,
  calories        float not null,
  protein         float,
  carbs           float,
  fat             float,
  serving_name    text,
  sort_order      int,
  is_active       boolean default true,
  created_at      timestamptz default now()
);

-- ── user_notification_prefs ───────────────────────────────────────────────────
create table if not exists user_notification_prefs (
  whatsapp_number text primary key references profiles(whatsapp_number) on delete cascade,
  morning         boolean default true,
  lunch           boolean default true,
  streak_risk     boolean default true,
  daily_summary   boolean default true,
  weekly          boolean default true,
  all_off         boolean default false,
  updated_at      timestamptz default now()
);

-- ── Indian food database (seed from INDB/IFCT before launch) ─────────────────
create table if not exists food_items_db (
  id                   uuid primary key default gen_random_uuid(),
  name                 text not null,
  name_hindi           text,
  aliases              text[],
  region               text,
  category             text,
  calories_per_100g    float,
  protein_per_100g     float,
  carbs_per_100g       float,
  fat_per_100g         float,
  fiber_per_100g       float,
  typical_serving_g    float,
  typical_serving_name text
);

-- ── Row-level security (enable after dev) ─────────────────────────────────────
-- alter table profiles            enable row level security;
-- alter table food_logs           enable row level security;
-- alter table conversation_state  enable row level security;
-- (Add policies as needed for direct client access — API uses service role key)
