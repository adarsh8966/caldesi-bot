const { supabase, getTodayIST } = require('../services/supabase');
const { sendTextMessage: sendMessage } = require('../services/meta');

async function runDailySummary() {
  const today = getTodayIST();

  const { data: users } = await supabase
    .from('profiles')
    .select('whatsapp_number, name, daily_calorie_target, protein_target_g')
    .eq('onboarding_complete', true);

  for (const user of users || []) {
    try {
      const { data: prefs } = await supabase
        .from('user_notification_prefs')
        .select('daily_summary, all_off')
        .eq('whatsapp_number', user.whatsapp_number)
        .single();
      if (prefs?.all_off || prefs?.daily_summary === false) continue;

      const { data: logs } = await supabase
        .from('food_logs')
        .select('total_calories, total_protein')
        .eq('whatsapp_number', user.whatsapp_number)
        .gte('logged_at', today + 'T00:00:00+05:30')
        .eq('user_confirmed', true);

      if (!logs || logs.length === 0) continue;

      const totalCal = logs.reduce((s, l) => s + (l.total_calories || 0), 0);
      const totalPro = logs.reduce((s, l) => s + (l.total_protein || 0), 0);
      const target   = user.daily_calorie_target || 1850;
      const proTarget = user.protein_target_g || 150;
      const remaining = target - totalCal;

      const { data: state } = await supabase
        .from('conversation_state')
        .select('outbound_count_today, outbound_reset_date, last_message_sent_at')
        .eq('whatsapp_number', user.whatsapp_number)
        .single();

      const count = state?.outbound_reset_date === today ? (state?.outbound_count_today || 0) : 0;
      if (count >= 3) continue;
      if (state?.last_message_sent_at) {
        const elapsed = Date.now() - new Date(state.last_message_sent_at).getTime();
        if (elapsed < 4 * 60 * 60 * 1000) continue;
      }

      let msg = `Today: ${Math.round(totalCal)} / ${target} kcal. ${Math.round(Math.max(remaining, 0))} remaining.\n`;
      msg += `Protein: ${Math.round(totalPro)} / ${proTarget}g`;
      if (totalPro < proTarget * 0.8) msg += ` — try a quick paneer snack! 💪`;

      await sendMessage(user.whatsapp_number, msg);
      await supabase.from('conversation_state').upsert({
        whatsapp_number: user.whatsapp_number,
        last_message_sent_at: new Date().toISOString(),
        outbound_count_today: count + 1,
        outbound_reset_date: today,
      }, { onConflict: 'whatsapp_number' });
    } catch (e) {
      console.error(`[DailySummary] ${user.whatsapp_number}:`, e.message);
    }
  }
}

module.exports = { runDailySummary };
