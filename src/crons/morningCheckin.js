const { supabase, getTodayIST } = require('../services/supabase');
const { sendTextMessage: sendMessage } = require('../services/meta');

async function runMorningCheckin() {
  const today = getTodayIST();
  const yesterday = new Date(today + 'T00:00:00+05:30');
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayStr = yesterday.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

  // Get all active/subscribed users who opted into morning notifications
  const { data: users, error } = await supabase
    .from('profiles')
    .select('whatsapp_number, name, daily_calorie_target')
    .eq('onboarding_complete', true)
    .not('whatsapp_number', 'is', null);

  if (error) { console.error('[MorningCheckin] DB error:', error); return; }

  for (const user of users) {
    try {
      // Check opt-in
      const { data: prefs } = await supabase
        .from('user_notification_prefs')
        .select('morning, all_off')
        .eq('whatsapp_number', user.whatsapp_number)
        .single();

      if (prefs?.all_off || prefs?.morning === false) continue;

      // Skip if already logged today
      const { data: todayLog } = await supabase
        .from('food_logs')
        .select('id')
        .eq('whatsapp_number', user.whatsapp_number)
        .gte('logged_at', today + 'T00:00:00+05:30')
        .limit(1)
        .single();

      if (todayLog) continue;

      // Check anti-annoyance: outbound count today
      const { data: state } = await supabase
        .from('conversation_state')
        .select('outbound_count_today, outbound_reset_date, last_message_sent_at')
        .eq('whatsapp_number', user.whatsapp_number)
        .single();

      const outboundDate = state?.outbound_reset_date;
      const count = outboundDate === today ? (state?.outbound_count_today || 0) : 0;
      if (count >= 3) continue;

      // 4-hour cooldown
      if (state?.last_message_sent_at) {
        const lastSent = new Date(state.last_message_sent_at);
        if (Date.now() - lastSent.getTime() < 4 * 60 * 60 * 1000) continue;
      }

      // Fetch yesterday's total
      const { data: yesterdayLogs } = await supabase
        .from('food_logs')
        .select('total_calories')
        .eq('whatsapp_number', user.whatsapp_number)
        .gte('logged_at', yesterdayStr + 'T00:00:00+05:30')
        .lte('logged_at', yesterdayStr + 'T23:59:59+05:30')
        .eq('user_confirmed', true);

      const yesterdayTotal = (yesterdayLogs || []).reduce((s, l) => s + (l.total_calories || 0), 0);

      const name = user.name || 'there';
      const target = user.daily_calorie_target || 1850;
      let msg = `Good morning ${name}! ☀️\n`;
      if (yesterdayTotal > 0) {
        msg += `Yesterday: ${Math.round(yesterdayTotal)} kcal. `;
      }
      msg += `Today's target: ${target} kcal.\nSend your first meal when you're ready 🌅`;

      await sendMessage(user.whatsapp_number, msg);
      await supabase.from('conversation_state').upsert({
        whatsapp_number: user.whatsapp_number,
        last_message_sent_at: new Date().toISOString(),
        outbound_count_today: count + 1,
        outbound_reset_date: today,
      }, { onConflict: 'whatsapp_number' });
    } catch (e) {
      console.error(`[MorningCheckin] Failed for ${user.whatsapp_number}:`, e.message);
    }
  }
}

module.exports = { runMorningCheckin };
