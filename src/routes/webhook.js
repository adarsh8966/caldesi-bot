const express = require('express');
const router = express.Router();

const {
  getProfile,
  upsertProfile,
  getConversationState,
  setConversationState,
  deleteUserData,
  getTodayIST,
} = require('../services/supabase');
const { sendTextMessage: sendMessage } = require('../services/meta');
const { handleOnboarding }  = require('../handlers/onboarding');
const { handleFoodImage, handleFoodText, getDailySummary, getWeeklySummary } = require('../handlers/foodLog');
const { handleEditing, handlePendingItemEdit, confirmAndSave } = require('../handlers/editLog');
const { handleProfileUpdate, detectUpdateIntent, buildSettingsMenu, handleSettingsMenuSelection } = require('../handlers/profile');
const { handleWaterLog }    = require('../handlers/water');
const { isNotificationCommand, handleNotificationCommand } = require('../handlers/notifications');
const { isTemplateTrigger, handleTemplateRequest, saveMealTemplateFromItems, listTemplates } = require('../handlers/templates');
const { isRecipeTrigger, handleRecipeFlow, saveRecipeFromContext } = require('../handlers/recipe');
const { checkFestive, isOccasionMessage, festiveReply } = require('../handlers/festive');
const { getOrSeedPresets, formatPresetsMessage, buildPresetFoodLog } = require('../handlers/quickAdd');
const { confirmAndSave: quickConfirm } = require('../handlers/editLog');

const PAYWALL_MSG = (link) =>
  `⏰ Your 14-day free trial has ended!\n\nContinue using Indian Cal AI for just ₹1,499/year.\n\nPay here: ${link || process.env.RAZORPAY_PAYMENT_LINK || 'https://rzp.io/l/indiancalai'}\n\nOnce paid, reply YES to reactivate.`;

const DPDP_CONSENT_MSG =
  `Before we start — I'll store your name, weight, height, and food logs to track your nutrition. Your data is stored securely and never sold.\nPrivacy policy: indiancalai.com/privacy\n\nType YES to continue or NO to cancel 🙏`;

const HELP_MSG =
  `Here's what you can do anytime 📋\n\n🍛 Send a photo or describe what you ate → I'll track it\n📊 Type 'today' → see today's total\n📈 Type 'week' → weekly breakdown\n⚙️ Type 'update' → change weight, goal, or activity\n🗑️ Type 'delete my account' → remove all your data\n❓ Type 'help' → see this list again`;

// ── Meta Cloud API webhook payload parser ─────────────────────────────────────

function parseMetaPayload(body) {
  try {
    const entry  = body?.entry?.[0];
    const change = entry?.changes?.[0];
    const value  = change?.value;

    if (!value?.messages?.length) return { whatsappNumber: null };

    const message        = value.messages[0];
    const whatsappNumber = message.from; // e.g. "919876543210"
    const type           = message.type;

    let text    = '';
    let mediaId = null;

    if (type === 'text') {
      text = message.text?.body || '';
    } else if (type === 'image') {
      mediaId = message.image?.id;
      text    = message.image?.caption || '';
    } else if (type === 'button') {
      text = message.button?.text || '';
    } else if (type === 'interactive') {
      text =
        message.interactive?.button_reply?.title ||
        message.interactive?.list_reply?.title || '';
    }

    return { whatsappNumber, type, text: text.trim(), mediaId };
  } catch (err) {
    console.error('[Webhook] parseMetaPayload error:', err);
    return { whatsappNumber: null };
  }
}

// ── Meta webhook verification (GET) ──────────────────────────────────────────

router.get('/', (req, res) => {
  const mode      = req.query['hub.mode'];
  const token     = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === process.env.WEBHOOK_VERIFY_TOKEN) {
    console.log('[Webhook] Meta verification successful');
    res.status(200).send(challenge);
  } else {
    console.warn('[Webhook] Meta verification failed — token mismatch');
    res.sendStatus(403);
  }
});

// ── Main webhook handler ──────────────────────────────────────────────────────

router.post('/', async (req, res) => {
  // Ack immediately — Meta expects 200 within 20s or will retry
  res.status(200).json({ status: 'ok' });

  try {
    const { whatsappNumber, type, text, mediaId } = parseMetaPayload(req.body);
    if (!whatsappNumber) return;

    let profile = await getProfile(whatsappNumber);
    let state   = await getConversationState(whatsappNumber);

    // ── New user → create profile, start consent ──────────────────────────
    if (!profile) {
      await upsertProfile(whatsappNumber, { whatsapp_number: whatsappNumber });
      await setConversationState(whatsappNumber, { current_step: 'onboarding_consent' });
      await sendMessage(whatsappNumber, DPDP_CONSENT_MSG);
      return;
    }

    const step = state?.current_step || 'onboarding_consent';

    // ── Onboarding flow ───────────────────────────────────────────────────
    if (step.startsWith('onboarding_')) {
      const { reply } = await handleOnboarding(step, text, profile, whatsappNumber);
      await sendMessage(whatsappNumber, reply);
      return;
    }

    // ── Trial expired → paywall ───────────────────────────────────────────
    if (step === 'trial_expired') {
      if (text.toLowerCase() === 'yes') {
        // Check if payment was actually made (poll subscription)
        const { supabase } = require('../services/supabase');
        const { data: sub } = await supabase
          .from('subscriptions')
          .select('status')
          .eq('whatsapp_number', whatsappNumber)
          .single();
        if (sub?.status === 'active') {
          await setConversationState(whatsappNumber, { current_step: 'active' });
          await sendMessage(whatsappNumber, `Welcome back! 🎉 Your subscription is active.\n\nSend me your next meal to log it!`);
        } else {
          await sendMessage(whatsappNumber, PAYWALL_MSG());
        }
      } else {
        await sendMessage(whatsappNumber, PAYWALL_MSG());
      }
      return;
    }

    // ── Editing log (inline edit/confirm/cancel) ───────────────────────────
    if (step === 'editing_log') {
      const pendingLog = state?.pending_log;
      if (!pendingLog) {
        await setConversationState(whatsappNumber, { current_step: 'active' });
        await sendMessage(whatsappNumber, "That log expired. Please send your meal again.");
        return;
      }

      // Pending single-item edit (from "edit N" prompt, waiting for reply)
      if (state?.pending_edit_idx != null && !text.toLowerCase().startsWith('edit') && !text.toLowerCase().startsWith('ok')) {
        const reply = await handlePendingItemEdit(text, pendingLog, state.pending_edit_idx, profile);
        await sendMessage(whatsappNumber, reply);
        return;
      }

      const reply = await handleEditing(text, pendingLog, profile);
      await sendMessage(whatsappNumber, reply);
      return;
    }

    // ── Profile update flows ───────────────────────────────────────────────
    const updateSteps = [
      'updating_weight', 'updating_goal', 'updating_activity',
      'updating_name', 'updating_calories_manual', 'updating_diet',
    ];
    if (updateSteps.includes(step)) {
      profile = await getProfile(whatsappNumber); // refresh
      const { reply, nextStep } = await handleProfileUpdate(step, text, profile);
      await sendMessage(whatsappNumber, reply);
      return;
    }

    // ── Recipe builder flows ───────────────────────────────────────────────
    if (['recipe_portions', 'recipe_ingredients', 'recipe_confirm'].includes(step)) {
      profile = await getProfile(whatsappNumber);
      state   = await getConversationState(whatsappNumber);

      // Save recipe shorthand: "SAVE Maa ki dal"
      const saveMatch = text.match(/^SAVE\s+(.+)/i);
      if (saveMatch && step === 'recipe_confirm') {
        const name = saveMatch[1].trim();
        await saveRecipeFromContext(whatsappNumber, name, state.recipe_context);
        await setConversationState(whatsappNumber, { current_step: 'active', recipe_context: null });
        await sendMessage(whatsappNumber, `Saved! '${name}' (${Math.round(state.recipe_context?.result?.per_serving?.calories || 0)} kcal/serving) stored ✅\nNext time just type '${name.toLowerCase()}' and I'll log it instantly.`);
        return;
      }

      if (step === 'recipe_confirm' && (text.toLowerCase() === 'y' || text.toLowerCase() === 'yes')) {
        const ctx = state.recipe_context;
        const fakeLog = {
          items: [{ name: ctx.food_name, quantity: `1 of ${ctx.servings} servings`, ...ctx.result.per_serving, confidence: ctx.result.confidence }],
          total: ctx.result.per_serving,
          confidence: ctx.result.confidence,
        };
        await setConversationState(whatsappNumber, {
          current_step: 'editing_log',
          pending_log: fakeLog,
          pending_log_created_at: new Date().toISOString(),
          recipe_context: null,
        });
        const reply = await confirmAndSave(fakeLog, profile);
        await sendMessage(whatsappNumber, reply);
        return;
      }

      const reply = await handleRecipeFlow(state, text, profile);
      if (reply) await sendMessage(whatsappNumber, reply);
      return;
    }

    // ── Active state ──────────────────────────────────────────────────────
    // Refresh profile to get latest targets
    profile = await getProfile(whatsappNumber);

    // System commands (always available)
    const lower = text.toLowerCase().trim();

    if (lower === 'delete my account') {
      await deleteUserData(whatsappNumber);
      await sendMessage(whatsappNumber, 'All your data has been deleted. Goodbye! 🙏\nMessage us again anytime to start fresh.');
      return;
    }

    if (lower === 'help') {
      await sendMessage(whatsappNumber, HELP_MSG);
      return;
    }

    if (lower === 'today') {
      const reply = await getDailySummary(profile);
      await sendMessage(whatsappNumber, reply);
      return;
    }

    if (lower === 'week') {
      const reply = await getWeeklySummary(profile);
      await sendMessage(whatsappNumber, reply);
      return;
    }

    if (lower === 'my templates') {
      const reply = await listTemplates(whatsappNumber);
      await sendMessage(whatsappNumber, reply);
      return;
    }

    // Notification commands
    if (isNotificationCommand(lower)) {
      const reply = await handleNotificationCommand(text, profile);
      if (reply) { await sendMessage(whatsappNumber, reply); return; }
    }

    // Festive / occasion day detection
    const festivalToday = checkFestive();
    if (isOccasionMessage(text) || (festivalToday && step === 'active')) {
      const name = festivalToday?.name || 'this occasion';
      await sendMessage(whatsappNumber, festiveReply(name));
      if (!festivalToday) return; // user-triggered, done
      // for festival auto-detect, continue to log food if they sent one
    }

    // Profile update intent
    const updateIntent = detectUpdateIntent(text);
    if (updateIntent === 'menu') {
      await sendMessage(whatsappNumber, buildSettingsMenu(profile));
      // If they send a number next, handleSettingsMenuSelection picks it up
      await setConversationState(whatsappNumber, { current_step: 'settings_menu' });
      return;
    }

    // Settings menu in-flight digit selection
    if (step === 'settings_menu') {
      const prompt = await handleSettingsMenuSelection(text, profile);
      if (prompt) { await sendMessage(whatsappNumber, prompt); return; }
    }

    if (updateIntent && updateIntent !== 'menu') {
      const stepMap = {
        weight:   { step: 'updating_weight',          prompt: "What's your current weight now? (in kg)" },
        goal:     { step: 'updating_goal',            prompt: "What's your new goal?\n1️⃣ Lose weight\n2️⃣ Build muscle\n3️⃣ Stay healthy" },
        activity: { step: 'updating_activity',        prompt: "How active are you now?\n1️⃣ Sedentary\n2️⃣ Light — gym 1–3x/week\n3️⃣ Moderate — gym 3–5x/week\n4️⃣ Active — gym 6–7x/week" },
        name:     { step: 'updating_name',            prompt: "What would you like your name to be?" },
        calories: { step: 'updating_calories_manual', prompt: "What would you like your daily calorie target to be? (in kcal)" },
        diet:     { step: 'updating_diet',            prompt: "What's your diet style?\n1️⃣ Standard\n2️⃣ Vegetarian\n3️⃣ Vegan\n4️⃣ Jain\n5️⃣ High protein\n6️⃣ Intermittent fasting" },
      };
      const entry = stepMap[updateIntent];
      if (entry) {
        await setConversationState(whatsappNumber, { current_step: entry.step });
        await sendMessage(whatsappNumber, entry.prompt);
        return;
      }
    }

    // Template commands
    if (isTemplateTrigger(text)) {
      const result = await handleTemplateRequest(text, profile);
      if (typeof result === 'string') {
        await sendMessage(whatsappNumber, result);
      } else {
        // Store items in state for bulk confirm
        await setConversationState(whatsappNumber, {
          current_step: 'template_confirm',
          pending_template: { items: result.items, totalCalories: result.totalCalories },
        });
        await sendMessage(whatsappNumber, result.msg);
      }
      return;
    }

    // Template confirm step
    if (step === 'template_confirm') {
      state = await getConversationState(whatsappNumber);
      const tmpl = state?.pending_template;
      if (!tmpl) {
        await setConversationState(whatsappNumber, { current_step: 'active' });
        return;
      }

      // "save as [name]"
      const saveAsMatch = text.match(/save as (.+)/i);
      if (saveAsMatch) {
        const reply = await saveMealTemplateFromItems(whatsappNumber, saveAsMatch[1].trim(), tmpl.items, tmpl.totalCalories);
        await setConversationState(whatsappNumber, { current_step: 'active', pending_template: null });
        await sendMessage(whatsappNumber, reply);
        return;
      }

      const upperMsg = text.trim().toUpperCase();
      if (upperMsg === 'Y' || upperMsg === 'YES') {
        // Bulk insert all items
        const fakeLog = {
          items: tmpl.items,
          total: { calories: tmpl.totalCalories, protein: 0, carbs: 0, fat: 0 },
          confidence: 'high',
        };
        await setConversationState(whatsappNumber, {
          current_step: 'editing_log',
          pending_log: fakeLog,
          pending_log_created_at: new Date().toISOString(),
          pending_template: null,
        });
        const reply = await confirmAndSave(fakeLog, profile);
        await sendMessage(whatsappNumber, reply);
        return;
      }

      // Exclude by numbers: "2 4"
      const excludeNums = text.match(/\d+/g);
      if (excludeNums) {
        const excluded = new Set(excludeNums.map((n) => parseInt(n) - 1));
        const filteredItems = tmpl.items.filter((_, i) => !excluded.has(i));
        const filteredCal   = filteredItems.reduce((s, item) => s + (item.calories || 0), 0);
        const fakeLog = {
          items: filteredItems,
          total: { calories: filteredCal, protein: 0, carbs: 0, fat: 0 },
          confidence: 'high',
        };
        await setConversationState(whatsappNumber, {
          current_step: 'editing_log',
          pending_log: fakeLog,
          pending_log_created_at: new Date().toISOString(),
          pending_template: null,
        });
        const reply = await confirmAndSave(fakeLog, profile);
        await sendMessage(whatsappNumber, reply);
        return;
      }

      await sendMessage(whatsappNumber, "Reply Y to log all, or send numbers to exclude (e.g. '2 4' to skip items 2 and 4).");
      return;
    }

    // Recipe trigger
    if (isRecipeTrigger(text)) {
      await setConversationState(whatsappNumber, { current_step: 'recipe_portions', recipe_context: { food_name: text } });
      const reply = await handleRecipeFlow({ current_step: 'recipe_portions' }, text, profile);
      await sendMessage(whatsappNumber, "How many portions did you make? (e.g. '4 servings', 'feeds 3 people')");
      return;
    }

    // Water tracker keywords
    const WATER_KEYWORDS = /drank|water|paani|pani|chai|juice|lassi|coconut|nimbu|chaas|buttermilk|milk|coffee/i;
    if (WATER_KEYWORDS.test(text) && type === 'text') {
      const waterReply = await handleWaterLog(text, profile);
      if (waterReply) {
        await sendMessage(whatsappNumber, waterReply);
        return;
      }
    }

    // Quick-add preset digit response
    const presets = await getOrSeedPresets(whatsappNumber);
    const presetIdx = parseInt(text) - 1;
    if (!isNaN(presetIdx) && presetIdx >= 0 && presetIdx < presets.length && step === 'active') {
      const preset = presets[presetIdx];
      const fakeLog = buildPresetFoodLog(preset);
      const reply = await confirmAndSave(fakeLog, profile);
      await sendMessage(whatsappNumber, reply);
      return;
    }

    if (lower === 'skip') {
      await sendMessage(whatsappNumber, 'Got it! Send me your next meal anytime 🍛');
      return;
    }

    if (lower === 'my presets') {
      const reply = formatPresetsMessage(presets);
      await sendMessage(whatsappNumber, reply);
      return;
    }

    // ── Food logging: image ────────────────────────────────────────────────
    if (type === 'image' && mediaId) {
      const reply = await handleFoodImage(mediaId, profile);
      await sendMessage(whatsappNumber, reply);
      return;
    }

    // ── Food logging: text ─────────────────────────────────────────────────
    if (text.length > 2) {
      const reply = await handleFoodText(text, profile);
      await sendMessage(whatsappNumber, reply);

      // Append quick-add presets after confirmed log
      const presetMsg = formatPresetsMessage(presets);
      await sendMessage(whatsappNumber, presetMsg);
      return;
    }

    // Fallback
    await sendMessage(whatsappNumber, "I didn't understand that. Type 'help' to see what you can do 🙏");
  } catch (err) {
    console.error('[Webhook] Unhandled error:', err);
  }
});

// Razorpay payment webhook
router.post('/payment', async (req, res) => {
  res.status(200).json({ status: 'ok' });
  try {
    const event = req.body.event;
    if (event !== 'payment.captured') return;

    const payment = req.body.payload?.payment?.entity;
    const whatsappNumber = payment?.notes?.whatsapp_number;
    if (!whatsappNumber) return;

    const plan = payment?.notes?.plan || 'yearly';
    const now  = new Date();
    const ends = new Date(now);
    if (plan === 'monthly')   ends.setMonth(ends.getMonth() + 1);
    if (plan === 'quarterly') ends.setMonth(ends.getMonth() + 3);
    if (plan === 'yearly')    ends.setFullYear(ends.getFullYear() + 1);

    const { supabase } = require('../services/supabase');
    await supabase.from('subscriptions').upsert({
      whatsapp_number: whatsappNumber,
      status: 'active',
      plan,
      current_period_ends_at: ends.toISOString(),
      razorpay_payment_id: payment.id,
    }, { onConflict: 'whatsapp_number' });

    await supabase
      .from('conversation_state')
      .update({ current_step: 'active' })
      .eq('whatsapp_number', whatsappNumber);

    const { sendTextMessage } = require('../services/meta');
    await sendTextMessage(whatsappNumber, `🎉 Payment confirmed! You're all set.\n\nYour Indian Cal AI subscription is now active. Keep sending those meals! 🍛`);
  } catch (e) {
    console.error('[PaymentWebhook]', e);
  }
});

module.exports = router;
