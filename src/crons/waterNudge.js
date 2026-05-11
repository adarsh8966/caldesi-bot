const { supabase, getTodayIST } = require('../services/supabase');
const { sendTextMessage: sendMessage } = require('../services/meta');
const { calculateWaterGoal } = require('../handlers/water');

async function runWaterNudge() {
  const today = getTodayIST();

  const { data: users } = await supabase
    .from('profiles')
    .select('whatsapp_number, name, weight_kg')
    .eq('onboarding_complete', true);

  for (const user of users || []) {
    try {
      const { data: dailyLog } = await supabase
        .from('daily_logs')
        .select('water_ml')
        .eq('whatsapp_number', user.whatsapp_number)
        .eq('log_date', today)
        .single();

      const waterMl = dailyLog?.water_ml || 0;
      const goal = calculateWaterGoal(user);

      // Only nudge if water goal < 50%
      if (waterMl >= goal * 0.5) continue;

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

      const remaining = ((goal - waterMl) / 1000).toFixed(1);
      const current   = (waterMl / 1000).toFixed(1);

      await sendMessage(
        user.whatsapp_number,
        `You're at ${current}L today — ${remaining}L to go before bed! 💧`
      );
      await supabase.from('conversation_state').upsert({
        whatsapp_number: user.whatsapp_number,
        last_message_sent_at: new Date().toISOString(),
        outbound_count_today: count + 1,
        outbound_reset_date: today,
      }, { onConflict: 'whatsapp_number' });
    } catch (e) {
      console.error(`[WaterNudge] ${user.whatsapp_number}:`, e.message);
    }
  }
}

module.exports = { runWaterNudge };
