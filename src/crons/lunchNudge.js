const { supabase, getTodayIST } = require('../services/supabase');
const { sendTextMessage: sendMessage } = require('../services/meta');

async function runLunchNudge() {
  const today = getTodayIST();
  const since11am = today + 'T05:30:00Z'; // 11am IST = 05:30 UTC

  const { data: users } = await supabase
    .from('profiles')
    .select('whatsapp_number, name')
    .eq('onboarding_complete', true);

  for (const user of users || []) {
    try {
      const { data: prefs } = await supabase
        .from('user_notification_prefs')
        .select('lunch, all_off')
        .eq('whatsapp_number', user.whatsapp_number)
        .single();
      if (prefs?.all_off || prefs?.lunch === false) continue;

      const { data: recentLog } = await supabase
        .from('food_logs')
        .select('id')
        .eq('whatsapp_number', user.whatsapp_number)
        .gte('logged_at', since11am)
        .limit(1)
        .single();

      if (recentLog) continue;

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

      await sendMessage(
        user.whatsapp_number,
        `Haven't logged lunch yet!\nSend a quick meal log when you eat 🍽️`
      );
      await supabase.from('conversation_state').upsert({
        whatsapp_number: user.whatsapp_number,
        last_message_sent_at: new Date().toISOString(),
        outbound_count_today: count + 1,
        outbound_reset_date: today,
      }, { onConflict: 'whatsapp_number' });
    } catch (e) {
      console.error(`[LunchNudge] ${user.whatsapp_number}:`, e.message);
    }
  }
}

module.exports = { runLunchNudge };
