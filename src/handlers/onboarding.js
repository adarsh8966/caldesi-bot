const { upsertProfile, setConversationState, upsertSubscription, upsertNotificationPrefs } = require('../services/supabase');
const { calcTargets } = require('../services/tdee');

const GOALS = { '1': 'lose', '2': 'gain', '3': 'maintain' };
const ACTIVITIES = { '1': 'sedentary', '2': 'light', '3': 'moderate', '4': 'active' };
const DIETS = {
  '1': 'standard',
  '2': 'vegetarian',
  '3': 'vegan',
  '4': 'jain',
  '5': 'high_protein',
  '6': 'intermittent_fasting',
};
const DIET_LABELS = {
  standard: 'Standard (anything goes)',
  vegetarian: 'Vegetarian',
  vegan: 'Vegan',
  jain: 'Jain (no root vegetables)',
  high_protein: 'High Protein',
  intermittent_fasting: 'Intermittent Fasting (16:8)',
};

async function handleOnboarding(step, text, profile, whatsappNumber) {
  const msg = text.trim();

  switch (step) {
    case 'onboarding_consent': {
      if (msg.toLowerCase() !== 'yes') {
        return {
          reply:
            "No problem! If you change your mind, just message again 🙏\n" +
            "Type YES anytime to get started.",
          nextStep: 'onboarding_consent',
        };
      }
      await upsertProfile(whatsappNumber, { dpdp_consent_at: new Date().toISOString() });
      await setConversationState(whatsappNumber, { current_step: 'onboarding_name' });
      return {
        reply:
          "Hi! I'm your personal nutrition coach 🥗 I'll help you track calories for Indian food — just send me a photo or tell me what you ate.\n\nFirst, what's your name?",
        nextStep: 'onboarding_name',
      };
    }

    case 'onboarding_name': {
      const name = msg.split(' ')[0]; // first word only
      await upsertProfile(whatsappNumber, { name });
      await setConversationState(whatsappNumber, { current_step: 'onboarding_goal' });
      return {
        reply:
          `Nice to meet you ${name}! What's your goal?\n1️⃣ Lose weight\n2️⃣ Build muscle\n3️⃣ Stay healthy\n\nReply with 1, 2, or 3`,
        nextStep: 'onboarding_goal',
      };
    }

    case 'onboarding_goal': {
      const goal = GOALS[msg];
      if (!goal) return { reply: 'Please reply with 1, 2, or 3.', nextStep: 'onboarding_goal' };
      await upsertProfile(whatsappNumber, { goal });
      await setConversationState(whatsappNumber, { current_step: 'onboarding_weight' });
      return {
        reply: "Got it. What's your current weight (in kg)?",
        nextStep: 'onboarding_weight',
      };
    }

    case 'onboarding_weight': {
      const weight = parseFloat(msg);
      if (isNaN(weight) || weight < 20 || weight > 300) {
        return { reply: 'Please enter a valid weight in kg (e.g. 75).', nextStep: 'onboarding_weight' };
      }
      await upsertProfile(whatsappNumber, { weight_kg: weight });
      await setConversationState(whatsappNumber, { current_step: 'onboarding_height' });
      return { reply: 'And your height (in cm)?', nextStep: 'onboarding_height' };
    }

    case 'onboarding_height': {
      const height = parseFloat(msg);
      if (isNaN(height) || height < 100 || height > 250) {
        return { reply: 'Please enter a valid height in cm (e.g. 170).', nextStep: 'onboarding_height' };
      }
      await upsertProfile(whatsappNumber, { height_cm: height });
      await setConversationState(whatsappNumber, { current_step: 'onboarding_activity' });
      return {
        reply:
          'How active are you?\n1️⃣ Sedentary — desk job, little exercise\n2️⃣ Light — gym 1–3x/week\n3️⃣ Moderate — gym 3–5x/week\n4️⃣ Active — gym 6–7x/week or physical job\n\nReply 1, 2, 3, or 4',
        nextStep: 'onboarding_activity',
      };
    }

    case 'onboarding_activity': {
      const activity = ACTIVITIES[msg];
      if (!activity) return { reply: 'Please reply with 1, 2, 3, or 4.', nextStep: 'onboarding_activity' };
      await upsertProfile(whatsappNumber, { activity_level: activity });
      await setConversationState(whatsappNumber, { current_step: 'onboarding_diet' });
      return {
        reply:
          "One more — what's your diet style?\n1️⃣ Standard (anything goes)\n2️⃣ Vegetarian\n3️⃣ Vegan\n4️⃣ Jain (no root vegetables)\n5️⃣ High protein\n6️⃣ Intermittent fasting (16:8)\n\nReply 1–6",
        nextStep: 'onboarding_diet',
      };
    }

    case 'onboarding_diet': {
      const diet = DIETS[msg];
      if (!diet) return { reply: 'Please reply with a number from 1 to 6.', nextStep: 'onboarding_diet' };
      await upsertProfile(whatsappNumber, { diet_preference: diet });

      if (diet === 'intermittent_fasting') {
        await setConversationState(whatsappNumber, { current_step: 'onboarding_diet_window' });
        return {
          reply: "What's your eating window? (e.g. 12pm–8pm)",
          nextStep: 'onboarding_diet_window',
        };
      }

      return completeOnboarding(whatsappNumber, profile, diet);
    }

    case 'onboarding_diet_window': {
      const window = parseEatingWindow(msg);
      if (window) {
        await upsertProfile(whatsappNumber, {
          eating_window_start: window.start,
          eating_window_end: window.end,
        });
      }
      return completeOnboarding(whatsappNumber, profile, profile.diet_preference || 'intermittent_fasting');
    }

    default:
      return { reply: "Something went wrong. Type 'help' to restart.", nextStep: 'active' };
  }
}

async function completeOnboarding(whatsappNumber, profile, dietPreference) {
  const freshProfile = { ...profile, diet_preference: dietPreference };
  const targets = calcTargets(freshProfile);

  await upsertProfile(whatsappNumber, {
    daily_calorie_target: targets.calories,
    protein_target_g: targets.protein,
    onboarding_complete: true,
  });

  // 14-day trial
  const trialStart = new Date();
  const trialEnd   = new Date(trialStart);
  trialEnd.setDate(trialEnd.getDate() + 14);
  await upsertSubscription(whatsappNumber, {
    status: 'trial',
    trial_start_at: trialStart.toISOString(),
    trial_ends_at: trialEnd.toISOString(),
  });

  // Default notification prefs
  await upsertNotificationPrefs(whatsappNumber, {});

  await setConversationState(whatsappNumber, { current_step: 'active' });

  const macroLine = `Protein: ${targets.protein}g | Carbs: ${targets.carbs}g | Fat: ${targets.fat}g`;

  return {
    reply:
      `Perfect! Based on your details, your daily calorie target is ${targets.calories} kcal 🎯\n${macroLine}\n\n` +
      `You're all set! Send me a photo of your next meal or tell me what you ate.\n\n` +
      `💡 Tip: Type 'update' anytime to change your weight, goal, or activity level.\n\n` +
      `Here's what you can do:\n` +
      `🍛 Photo or text → I'll track it\n📊 'today' → daily total\n📈 'week' → weekly breakdown\n⚙️ 'update' → change settings\n🗑️ 'delete my account' → remove all data\n❓ 'help' → see this list`,
    nextStep: 'active',
  };
}

function parseEatingWindow(text) {
  const match = text.match(/(\d{1,2}(?::\d{2})?(?:am|pm)?)\s*[-–to]+\s*(\d{1,2}(?::\d{2})?(?:am|pm)?)/i);
  if (!match) return null;
  return { start: match[1], end: match[2] };
}

module.exports = { handleOnboarding };
