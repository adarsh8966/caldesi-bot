const { getTodayIST } = require('../services/supabase');
const { getFestivalForDate } = require('../data/festivalCalendar');

const OCCASION_KEYWORDS = [
  "wedding", "shaadi", "festival", "cheat day", "occasion", "celebration",
  "diwali", "holi", "eid", "navratri", "christmas", "birthday", "anniversary",
  "party", "function", "it's a", "its a",
];

function isFestiveDay(dateStr) {
  return getFestivalForDate(dateStr);
}

function isOccasionMessage(text) {
  const lower = text.toLowerCase();
  return OCCASION_KEYWORDS.some((kw) => lower.includes(kw));
}

function festiveReply(festivalName) {
  const name = festivalName || 'occasion';
  return `🎉 Happy ${name}! Today's a special occasion —
I'll track what you eat but won't judge overages or affect your streak.

Enjoy the celebrations! Just send me your meals so we have a record 🪔`;
}

function checkFestive() {
  const today = getTodayIST();
  return isFestiveDay(today);
}

module.exports = { checkFestive, isOccasionMessage, festiveReply, isFestiveDay };
