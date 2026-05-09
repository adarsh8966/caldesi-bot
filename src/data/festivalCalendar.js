// IST dates for major Indian festivals. Expand before launch.
const festivals = [
  // 2025
  { name: 'Makar Sankranti',   date: '2025-01-14' },
  { name: 'Republic Day',      date: '2025-01-26' },
  { name: 'Maha Shivratri',    date: '2025-02-26' },
  { name: 'Holi',              date: '2025-03-14' },
  { name: 'Eid ul-Fitr',       date: '2025-03-31' },
  { name: 'Ram Navami',        date: '2025-04-06' },
  { name: 'Baisakhi',         date: '2025-04-14' },
  { name: 'Good Friday',       date: '2025-04-18' },
  { name: 'Buddha Purnima',    date: '2025-05-12' },
  { name: 'Eid al-Adha',       date: '2025-06-07' },
  { name: 'Independence Day',  date: '2025-08-15' },
  { name: 'Janmashtami',       date: '2025-08-16' },
  { name: 'Ganesh Chaturthi',  date: '2025-08-27' },
  { name: 'Navratri begins',   date: '2025-09-29' },
  { name: 'Dussehra',          date: '2025-10-02' },
  { name: 'Diwali',            date: '2025-10-20' },
  { name: 'Govardhan Puja',    date: '2025-10-21' },
  { name: 'Bhai Dooj',         date: '2025-10-22' },
  { name: 'Chhath Puja',       date: '2025-10-28' },
  { name: 'Guru Nanak Jayanti',date: '2025-11-05' },
  { name: 'Christmas',         date: '2025-12-25' },
  // 2026
  { name: 'Makar Sankranti',   date: '2026-01-14' },
  { name: 'Republic Day',      date: '2026-01-26' },
  { name: 'Holi',              date: '2026-03-02' },
  { name: 'Eid ul-Fitr',       date: '2026-03-21' },
  { name: 'Baisakhi',         date: '2026-04-14' },
  { name: 'Independence Day',  date: '2026-08-15' },
  { name: 'Janmashtami',       date: '2026-08-05' },
  { name: 'Ganesh Chaturthi',  date: '2026-09-15' },
  { name: 'Dussehra',          date: '2026-10-22' },
  { name: 'Diwali',            date: '2026-10-19' },
  { name: 'Christmas',         date: '2026-12-25' },
];

function getFestivalForDate(dateStr) {
  return festivals.find((f) => f.date === dateStr) || null;
}

module.exports = { festivals, getFestivalForDate };
