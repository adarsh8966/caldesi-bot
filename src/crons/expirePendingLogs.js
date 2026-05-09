const { supabase } = require('../services/supabase');

async function runExpirePendingLogs() {
  const thirtyMinutesAgo = new Date(Date.now() - 30 * 60 * 1000).toISOString();

  const { error } = await supabase
    .from('conversation_state')
    .update({
      pending_log: null,
      pending_log_created_at: null,
      current_step: 'active',
      pending_edit_idx: null,
    })
    .eq('current_step', 'editing_log')
    .lt('pending_log_created_at', thirtyMinutesAgo);

  if (error) console.error('[ExpirePendingLogs] Error:', error);
  else console.log('[ExpirePendingLogs] Expired stale pending logs.');
}

module.exports = { runExpirePendingLogs };
