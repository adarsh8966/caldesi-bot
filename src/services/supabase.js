const { createClient } = require('@supabase/supabase-js');

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

// ── Profiles ──────────────────────────────────────────────────────────────────

async function getProfile(whatsappNumber) {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('whatsapp_number', whatsappNumber)
    .single();
  if (error && error.code !== 'PGRST116') throw error;
  return data;
}

async function upsertProfile(whatsappNumber, fields) {
  const { data, error } = await supabase
    .from('profiles')
    .upsert({ whatsapp_number: whatsappNumber, ...fields }, { onConflict: 'whatsapp_number' })
    .select()
    .single();
  if (error) throw error;
  return data;
}

async function logWeightHistory(whatsappNumber, weightKg) {
  const { error } = await supabase
    .from('weight_history')
    .insert({ whatsapp_number: whatsappNumber, weight_kg: weightKg });
  if (error) throw error;
}

// ── Conversation state ────────────────────────────────────────────────────────

async function getConversationState(whatsappNumber) {
  const { data, error } = await supabase
    .from('conversation_state')
    .select('*')
    .eq('whatsapp_number', whatsappNumber)
    .single();
  if (error && error.code !== 'PGRST116') throw error;
  return data;
}

async function setConversationState(whatsappNumber, fields) {
  const { data, error } = await supabase
    .from('conversation_state')
    .upsert(
      { whatsapp_number: whatsappNumber, ...fields },
      { onConflict: 'whatsapp_number' }
    )
    .select()
    .single();
  if (error) throw error;
  return data;
}

async function clearPendingLog(whatsappNumber) {
  return setConversationState(whatsappNumber, {
    pending_log: null,
    pending_log_created_at: null,
    current_step: 'active',
  });
}

// ── Food logs ─────────────────────────────────────────────────────────────────

async function saveFoodLog(whatsappNumber, logData) {
  const { data, error } = await supabase
    .from('food_logs')
    .insert({ whatsapp_number: whatsappNumber, ...logData })
    .select()
    .single();
  if (error) throw error;
  return data;
}

async function getTodayLogs(whatsappNumber) {
  const todayIST = getTodayIST();
  const startOfDay = `${todayIST}T00:00:00+05:30`;
  const endOfDay   = `${todayIST}T23:59:59+05:30`;
  const { data, error } = await supabase
    .from('food_logs')
    .select('*')
    .eq('whatsapp_number', whatsappNumber)
    .gte('logged_at', startOfDay)
    .lte('logged_at', endOfDay)
    .eq('user_confirmed', true)
    .order('logged_at', { ascending: true });
  if (error) throw error;
  return data || [];
}

async function getYesterdayLogs(whatsappNumber) {
  const yesterdayIST = subtractDays(getTodayIST(), 1);
  const start = `${yesterdayIST}T00:00:00+05:30`;
  const end   = `${yesterdayIST}T23:59:59+05:30`;
  const { data, error } = await supabase
    .from('food_logs')
    .select('*')
    .eq('whatsapp_number', whatsappNumber)
    .gte('logged_at', start)
    .lte('logged_at', end)
    .eq('user_confirmed', true)
    .order('logged_at', { ascending: true });
  if (error) throw error;
  return data || [];
}

async function getWeekLogs(whatsappNumber) {
  const todayIST = getTodayIST();
  const sevenDaysAgo = subtractDays(todayIST, 7);
  const { data, error } = await supabase
    .from('food_logs')
    .select('*')
    .eq('whatsapp_number', whatsappNumber)
    .gte('logged_at', `${sevenDaysAgo}T00:00:00+05:30`)
    .eq('user_confirmed', true)
    .order('logged_at', { ascending: true });
  if (error) throw error;
  return data || [];
}

// ── Daily aggregates ──────────────────────────────────────────────────────────

async function upsertDailyLog(whatsappNumber, logDate, fields) {
  const { error } = await supabase
    .from('daily_logs')
    .upsert(
      { whatsapp_number: whatsappNumber, log_date: logDate, ...fields },
      { onConflict: 'whatsapp_number,log_date' }
    );
  if (error) throw error;
}

async function getDailyLog(whatsappNumber, logDate) {
  const { data, error } = await supabase
    .from('daily_logs')
    .select('*')
    .eq('whatsapp_number', whatsappNumber)
    .eq('log_date', logDate)
    .single();
  if (error && error.code !== 'PGRST116') throw error;
  return data;
}

// ── Subscriptions ─────────────────────────────────────────────────────────────

async function getSubscription(whatsappNumber) {
  const { data, error } = await supabase
    .from('subscriptions')
    .select('*')
    .eq('whatsapp_number', whatsappNumber)
    .single();
  if (error && error.code !== 'PGRST116') throw error;
  return data;
}

async function upsertSubscription(whatsappNumber, fields) {
  const { error } = await supabase
    .from('subscriptions')
    .upsert({ whatsapp_number: whatsappNumber, ...fields }, { onConflict: 'whatsapp_number' });
  if (error) throw error;
}

// ── Quick presets ─────────────────────────────────────────────────────────────

async function getUserPresets(whatsappNumber) {
  const { data, error } = await supabase
    .from('user_quick_presets')
    .select('*')
    .eq('whatsapp_number', whatsappNumber)
    .eq('is_active', true)
    .order('sort_order', { ascending: true });
  if (error) throw error;
  return data || [];
}

async function insertPresets(presets) {
  const { error } = await supabase.from('user_quick_presets').insert(presets);
  if (error) throw error;
}

// ── Meal templates ────────────────────────────────────────────────────────────

async function saveMealTemplate(whatsappNumber, name, meals, totalCalories) {
  const { data, error } = await supabase
    .from('meal_templates')
    .insert({ whatsapp_number: whatsappNumber, name, meals, total_calories: totalCalories })
    .select()
    .single();
  if (error) throw error;
  return data;
}

async function getMealTemplates(whatsappNumber) {
  const { data, error } = await supabase
    .from('meal_templates')
    .select('*')
    .eq('whatsapp_number', whatsappNumber)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

async function getMealTemplateByName(whatsappNumber, name) {
  const { data, error } = await supabase
    .from('meal_templates')
    .select('*')
    .eq('whatsapp_number', whatsappNumber)
    .ilike('name', name)
    .single();
  if (error && error.code !== 'PGRST116') throw error;
  return data;
}

// ── Notification prefs ────────────────────────────────────────────────────────

async function getNotificationPrefs(whatsappNumber) {
  const { data, error } = await supabase
    .from('user_notification_prefs')
    .select('*')
    .eq('whatsapp_number', whatsappNumber)
    .single();
  if (error && error.code !== 'PGRST116') throw error;
  return data;
}

async function upsertNotificationPrefs(whatsappNumber, fields) {
  const { error } = await supabase
    .from('user_notification_prefs')
    .upsert({ whatsapp_number: whatsappNumber, ...fields }, { onConflict: 'whatsapp_number' });
  if (error) throw error;
}

// ── Recipes ───────────────────────────────────────────────────────────────────

async function saveRecipe(whatsappNumber, recipeData) {
  const { data, error } = await supabase
    .from('recipes')
    .insert({ whatsapp_number: whatsappNumber, ...recipeData })
    .select()
    .single();
  if (error) throw error;
  return data;
}

async function getRecipeByName(whatsappNumber, name) {
  const { data, error } = await supabase
    .from('recipes')
    .select('*')
    .eq('whatsapp_number', whatsappNumber)
    .ilike('name', name)
    .maybeSingle();
  if (error) throw error;
  return data;
}

// ── Utilities ─────────────────────────────────────────────────────────────────

function getTodayIST() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function subtractDays(dateStr, n) {
  const d = new Date(dateStr + 'T00:00:00+05:30');
  d.setDate(d.getDate() - n);
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

// ── Data deletion (DPDP) ──────────────────────────────────────────────────────

async function deleteUserData(whatsappNumber) {
  const tables = [
    'food_logs', 'weight_history', 'subscriptions', 'user_quick_presets',
    'meal_templates', 'user_notification_prefs', 'recipes', 'daily_logs',
    'conversation_state', 'profiles',
  ];
  for (const table of tables) {
    await supabase.from(table).delete().eq('whatsapp_number', whatsappNumber);
  }
}

module.exports = {
  supabase,
  getProfile, upsertProfile, logWeightHistory,
  getConversationState, setConversationState, clearPendingLog,
  saveFoodLog, getTodayLogs, getYesterdayLogs, getWeekLogs,
  upsertDailyLog, getDailyLog,
  getSubscription, upsertSubscription,
  getUserPresets, insertPresets,
  saveMealTemplate, getMealTemplates, getMealTemplateByName,
  getNotificationPrefs, upsertNotificationPrefs,
  saveRecipe, getRecipeByName,
  deleteUserData,
  getTodayIST, subtractDays,
};
