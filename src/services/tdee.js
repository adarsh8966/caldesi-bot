// TDEE (Total Daily Energy Expenditure) and macro calculations

const ACTIVITY_MULTIPLIERS = {
  sedentary: 1.2,
  light:     1.375,
  moderate:  1.55,
  active:    1.725,
};

const GOAL_ADJUSTMENTS = {
  lose:     -500,
  maintain: 0,
  gain:     300,
};

const MACRO_SPLITS = {
  standard:              { protein: 0.30, carbs: 0.45, fat: 0.25 },
  vegetarian:            { protein: 0.25, carbs: 0.50, fat: 0.25 },
  vegan:                 { protein: 0.20, carbs: 0.55, fat: 0.25 },
  jain:                  { protein: 0.25, carbs: 0.50, fat: 0.25 },
  high_protein:          { protein: 0.40, carbs: 0.35, fat: 0.25 },
  intermittent_fasting:  { protein: 0.30, carbs: 0.45, fat: 0.25 },
};

// Mifflin-St Jeor BMR
function calcBMR(weightKg, heightCm, age, gender) {
  const base = 10 * weightKg + 6.25 * heightCm - 5 * (age || 25);
  return gender === 'female' ? base - 161 : base + 5;
}

function calcTDEE(weightKg, heightCm, age, gender, activityLevel, goal) {
  const bmr    = calcBMR(weightKg, heightCm, age, gender);
  const tdee   = bmr * (ACTIVITY_MULTIPLIERS[activityLevel] || 1.375);
  const target = Math.round(tdee + (GOAL_ADJUSTMENTS[goal] || 0));
  return Math.max(1200, target);
}

function calcMacros(calories, dietPreference = 'standard') {
  const split = MACRO_SPLITS[dietPreference] || MACRO_SPLITS.standard;
  return {
    protein: Math.round((calories * split.protein) / 4),
    carbs:   Math.round((calories * split.carbs)   / 4),
    fat:     Math.round((calories * split.fat)      / 9),
  };
}

function calcTargets(profile) {
  const calories = calcTDEE(
    profile.weight_kg,
    profile.height_cm,
    profile.age,
    profile.gender,
    profile.activity_level,
    profile.goal
  );
  const macros = calcMacros(calories, profile.diet_preference);
  return { calories, ...macros };
}

module.exports = { calcTDEE, calcMacros, calcTargets };
