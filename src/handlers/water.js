const { upsertDailyLog, getDailyLog, getTodayIST } = require('../services/supabase');

const HYDRATION_CREDIT = {
  water:          1.00,
  coconut_water:  0.97,
  nimbu_pani:     0.95,
  chaas:          0.92,
  buttermilk:     0.92,
  chai:           0.90,
  milk:           0.87,
  fresh_juice:    0.88,
  cold_coffee:    0.85,
  lassi:          0.85,
  packaged_juice: 0.70,
};

const DRINK_PATTERNS = [
  { regex: /coconut water|nariyal pani/i,   type: 'coconut_water',  defaultMl: 250, label: 'Coconut water 🥥' },
  { regex: /nimbu pani|lemon water/i,        type: 'nimbu_pani',     defaultMl: 200, label: 'Nimbu pani 🍋' },
  { regex: /chaas|buttermilk|छाछ/i,          type: 'chaas',          defaultMl: 200, label: 'Chaas 🥛' },
  { regex: /lassi/i,                          type: 'lassi',          defaultMl: 250, label: 'Lassi 🥛' },
  { regex: /chai|tea/i,                       type: 'chai',           defaultMl: 150, label: 'Chai ☕' },
  { regex: /coffee/i,                         type: 'cold_coffee',    defaultMl: 200, label: 'Coffee ☕' },
  { regex: /milk|doodh/i,                     type: 'milk',           defaultMl: 200, label: 'Milk 🥛' },
  { regex: /juice|fresh/i,                    type: 'fresh_juice',    defaultMl: 200, label: 'Juice 🥤' },
  { regex: /water|paani|pani/i,               type: 'water',          defaultMl: 200, label: 'Water 💧' },
];

function parseDrink(text) {
  const mlMatch = text.match(/(\d+)\s*ml/i);
  const glassMatch = text.match(/(\d+)\s*glass/i);
  const cupMatch = text.match(/(\d+)\s*cup/i);
  const bottleMatch = text.match(/(\d+)\s*bottle/i);

  for (const pattern of DRINK_PATTERNS) {
    if (pattern.regex.test(text)) {
      let ml = pattern.defaultMl;
      if (mlMatch) ml = parseInt(mlMatch[1]);
      else if (glassMatch) ml = parseInt(glassMatch[1]) * 200;
      else if (cupMatch) ml = parseInt(cupMatch[1]) * 150;
      else if (bottleMatch) ml = parseInt(bottleMatch[1]) * 500;
      return { type: pattern.type, ml, label: pattern.label };
    }
  }
  return null;
}

function calculateWaterGoal(profile) {
  let goal = (profile.weight_kg || 70) * 33;
  goal += 250; // Indian climate add-on
  return Math.round(goal);
}

async function handleWaterLog(text, profile) {
  const drink = parseDrink(text);
  if (!drink) return null;

  const credit = HYDRATION_CREDIT[drink.type] || 1.0;
  const effectiveMl = Math.round(drink.ml * credit);

  const today = getTodayIST();
  const existing = await getDailyLog(profile.whatsapp_number, today);
  const currentWater = existing?.water_ml || 0;
  const newTotal = currentWater + effectiveMl;

  const waterBreakdown = {
    ...(existing?.water_breakdown || {}),
    [Date.now()]: { type: drink.type, raw_ml: drink.ml, credit_ml: effectiveMl },
  };

  await upsertDailyLog(profile.whatsapp_number, today, {
    water_ml: newTotal,
    water_breakdown: waterBreakdown,
  });

  const goal = calculateWaterGoal(profile);
  const goalL = (goal / 1000).toFixed(1);
  const totalL = (newTotal / 1000).toFixed(1);

  const creditPct = Math.round(credit * 100);
  let reply = `${drink.label} ${drink.ml}ml`;
  if (credit < 1) reply += ` (${creditPct}% credit = ${effectiveMl}ml)`;
  reply += `.\nToday: ${totalL}L / ${goalL}L goal 🫙`;

  if (newTotal >= goal) reply += '\n✅ Water goal reached!';

  return reply;
}

module.exports = { handleWaterLog, calculateWaterGoal, parseDrink };
