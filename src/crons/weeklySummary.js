const { supabase, getTodayIST, subtractDays } = require('../services/supabase');
const { sendTextMessage: sendMessage } = require('../services/meta');

async function runWeeklySummary() {
  const today = getTodayIST();
  const sevenDaysAgo = subtractDays(today, 7);

  const { data: users } = await supabase
    .from('profiles')
    .select('whatsapp_number, name, daily_calorie_target, protein_target_g, weight_kg')
    .eq('onboarding_complete', true);

  for (const user of users || []) {
    try {
      const { data: prefs } = await supabase
        .from('user_notification_prefs')
        .select('weekly, all_off')
        .eq('whatsapp_number', user.whatsapp_number)
        .single();
      if (prefs?.all_off || prefs?.weekly === false) continue;

      const { data: logs } = await supabase
        .from('food_logs')
        .select('total_calories, total_protein, logged_at')
        .eq('whatsapp_number', user.whatsapp_number)
        .gte('logged_at', sevenDaysAgo + 'T00:00:00+05:30')
        .eq('user_confirmed', true);

      if (!logs || logs.length === 0) continue;

      const byDay = {};
      for (const log of logs) {
        const date = new Date(log.logged_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
        byDay[date] = (byDay[date] || 0) + (log.total_calories || 0);
      }

      const days = Object.entries(byDay);
      const avgCal = days.reduce((s, [, c]) => s + c, 0) / days.length;
      const target  = user.daily_calorie_target || 1850;
      const daysOnTarget = days.filter(([, c]) => Math.abs(c - target) <= 150).length;

      const avgPro = logs.reduce((s, l) => s + (l.total_protein || 0), 0) / days.length;
      const proTarget = user.protein_target_g || 150;

      const bestDay  = days.reduce((best, d) => (Math.abs(d[1] - target) < Math.abs(best[1] - target) ? d : best), days[0]);
      const worstDay = days.reduce((worst, d) => (d[1] > worst[1] ? d : worst), days[0]);

      const dayLabel = (dateStr) =>
        new Date(dateStr + 'T00:00:00+05:30').toLocaleDateString('en-IN', { weekday: 'long' });

      let msg = `📊 Your week in review, ${user.name || 'there'}!\n\n`;
      msg += `Mon–Sun average: ${Math.round(avgCal)} kcal/day (target: ${target})\n`;
      msg += `Best day: ${dayLabel(bestDay[0])} (${Math.round(bestDay[1])} kcal)\n`;
      msg += `Hardest day: ${dayLabel(worstDay[0])} (${Math.round(worstDay[1])} kcal)\n\n`;
      msg += `You hit your target ${daysOnTarget}/${days.length} days this week 🔥\n`;
      msg += `Protein average: ${Math.round(avgPro)}g/day (target: ${proTarget}g)`;
      if (avgPro < proTarget * 0.8) msg += ` — try adding more dal, eggs, or paneer!`;
      msg += `\n\nKeep it up this week 💪`;

      await sendMessage(user.whatsapp_number, msg);
    } catch (e) {
      console.error(`[WeeklySummary] ${user.whatsapp_number}:`, e.message);
    }
  }
}

module.exports = { runWeeklySummary };
