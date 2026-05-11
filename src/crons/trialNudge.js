const { supabase, getTodayIST } = require('../services/supabase');
const { sendTextMessage: sendMessage } = require('../services/meta');

const PAYMENT_LINK = process.env.RAZORPAY_PAYMENT_LINK || 'https://rzp.io/l/indiancalai';

async function runTrialNudge() {
  const today = getTodayIST();
  const now   = new Date();

  const { data: subs } = await supabase
    .from('subscriptions')
    .select('whatsapp_number, trial_ends_at, status, plan')
    .eq('status', 'trial');

  for (const sub of subs || []) {
    try {
      const trialEnd  = new Date(sub.trial_ends_at);
      const daysLeft  = Math.ceil((trialEnd - now) / (1000 * 60 * 60 * 24));

      if (daysLeft > 3 || daysLeft <= 0) continue; // only nudge last 3 days

      const { data: profile } = await supabase
        .from('profiles')
        .select('name')
        .eq('whatsapp_number', sub.whatsapp_number)
        .single();

      const name = profile?.name || 'there';

      const { data: state } = await supabase
        .from('conversation_state')
        .select('outbound_count_today, outbound_reset_date, last_message_sent_at')
        .eq('whatsapp_number', sub.whatsapp_number)
        .single();

      const count = state?.outbound_reset_date === today ? (state?.outbound_count_today || 0) : 0;
      if (count >= 3) continue;
      if (state?.last_message_sent_at) {
        const elapsed = Date.now() - new Date(state.last_message_sent_at).getTime();
        if (elapsed < 4 * 60 * 60 * 1000) continue;
      }

      let msg;
      if (daysLeft === 1) {
        msg = `⏰ Last day of your free trial, ${name}!\n\nContinue tracking Indian food accurately for just ₹1,499/year.\n\nPay here: ${PAYMENT_LINK}`;
      } else {
        msg = `⏰ ${daysLeft} days left in your free trial, ${name}!\n\nLock in ₹1,499/year to keep tracking: ${PAYMENT_LINK}`;
      }

      await sendMessage(sub.whatsapp_number, msg);
      await supabase.from('conversation_state').upsert({
        whatsapp_number: sub.whatsapp_number,
        last_message_sent_at: new Date().toISOString(),
        outbound_count_today: count + 1,
        outbound_reset_date: today,
      }, { onConflict: 'whatsapp_number' });
    } catch (e) {
      console.error(`[TrialNudge] ${sub.whatsapp_number}:`, e.message);
    }
  }

  // Expire trials that ended
  await supabase
    .from('subscriptions')
    .update({ status: 'expired' })
    .eq('status', 'trial')
    .lt('trial_ends_at', now.toISOString());

  // Update conversation state to trial_expired for those users
  const { data: expired } = await supabase
    .from('subscriptions')
    .select('whatsapp_number')
    .eq('status', 'expired');

  for (const sub of expired || []) {
    await supabase
      .from('conversation_state')
      .update({ current_step: 'trial_expired' })
      .eq('whatsapp_number', sub.whatsapp_number)
      .eq('current_step', 'active');
  }
}

module.exports = { runTrialNudge };
