/**
 * Ready-made 200-hour YTTC syllabus: 25 teaching days of 8 hours over 30 calendar days
 * (days 7, 14, 21 and 28 are rest days, day 30 is for the certificate). Studios edit it freely after adding it.
 */
export type TemplateLesson = { dayNumber: number; startTime: string; kind: 'THEORY' | 'PRACTICAL' | 'TEACHING'; title: string; minutes: number };

const DAYS = [1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13, 15, 16, 17, 18, 19, 20, 22, 23, 24, 25, 26, 27, 29];

/** [asana practice, pranayama & meditation, alignment & technique, theory, teaching practice] for each teaching day. */
const PLAN: [string, string, string, string, string][] = [
  // Week 1: foundation
  ['Surya Namaskar A, step by step', 'Natural breath awareness', 'Tadasana and standing base', 'What is yoga? History and origins', 'Voice and clear instructions'],
  ['Surya Namaskar A and B', 'Abdominal breathing', 'Surya Namaskar alignment', 'Paths of yoga', 'Demonstrating a pose'],
  ['Standing poses: Trikonasana family', 'Full yogic breath', 'Trikonasana and Parsvakonasana', 'Eight limbs of yoga', 'Cueing breath with movement'],
  ['Standing poses: Virabhadrasana 1 and 2', 'Ujjayi breath', 'Virabhadrasana alignment', 'Bones and joints', 'Teaching one standing pose'],
  ['Standing balances: Vrikshasana', 'Body scan meditation', 'Using blocks and straps', 'Types of joint movement', 'Observing a student'],
  ['Foundation flow, 60 minutes', 'Yoga Nidra', 'Week 1 poses: corrections', 'Week 1 theory review', 'Teaching Surya Namaskar to a partner'],
  // Week 2: going deeper
  ['Seated poses and hip opening', 'Nadi Shodhana, basic', 'Dandasana and Sukhasana', 'Major muscle groups', 'Partner teaching, 10 minutes'],
  ['Forward bends', 'Nadi Shodhana with count', 'Paschimottanasana and hamstrings', 'The spine', 'Partner teaching: forward bends'],
  ['Seated twists', 'Kapalabhati, basics and safety', 'Ardha Matsyendrasana', 'Respiratory system and pranayama', 'Hands-on adjustment: consent and safety'],
  ['Core strength and Navasana', 'Trataka (steady gazing)', 'Plank and Chaturanga', 'Yoga Sutras: introduction', 'Partner teaching, 15 minutes'],
  ['Hip flow and gentle backbends', 'Breath counting meditation', 'Bhujangasana and Setu Bandhasana', 'Yamas and Niyamas', 'Giving modifications'],
  ['Moderate flow, 75 minutes', 'Yoga Nidra', 'Week 2 poses: corrections', 'Week 2 theory review', 'Teaching a 15-minute segment'],
  // Week 3: advanced practice and safety
  ['Backbends: Dhanurasana and Ustrasana', 'Bhramari', 'Backbend preparation and counter poses', 'Common injuries and prevention', 'Small group teaching, 20 minutes'],
  ['Arm balances: Bakasana preparation', 'Sheetali and Sheetkari', 'Wrist and shoulder safety', 'Contraindications: back, knee, blood pressure', 'Teaching with props'],
  ['Inversions: Sarvangasana preparation', 'Bandhas: introduction', 'Safe entry and exit from inversions', 'Nervous system and relaxation', 'Spotting and assisting'],
  ['Inversions: Sirsasana preparation', 'Mantra and chanting', 'Alternatives to headstand', 'Chakras, nadis and prana', 'Small group teaching, 30 minutes'],
  ['Restorative and Yin practice', 'Silent sitting meditation', 'Restorative set-ups', 'Bhagavad Gita: key ideas', 'Teaching beginners and seniors'],
  ['Advanced flow, 90 minutes', 'Yoga Nidra', 'Week 3 poses: corrections', 'Week 3 theory review', 'Teaching a 30-minute class'],
  // Week 4: becoming a teacher
  ['Class practice: beginner sequence', 'Leading a pranayama session', 'Sequencing: warm-up to Savasana', 'How to plan a class', 'Writing your own 60-minute sequence'],
  ['Class practice: intermediate sequence', 'Leading a meditation', 'Themes and peak poses', 'Ethics of a yoga teacher', 'Teaching 45 minutes with feedback'],
  ['Class practice: back-care yoga', 'Leading Yoga Nidra', 'Adapting for common conditions', 'Teaching pregnancy and seniors: limits and referral', 'Teaching 60 minutes, group A'],
  ['Class practice: trainee-led', 'Choice of pranayama', 'Adjustments: practice lab', 'Yoga business: pricing and students', 'Teaching 60 minutes, group B'],
  ['Class practice: trainee-led', 'Silent sitting meditation', 'Individual corrections', 'Online classes and marketing', 'Teaching 60 minutes, group C'],
  ['Full revision practice', 'Yoga Nidra', 'Practical exam preparation', 'Complete theory revision', 'Mock practical exam'],
  // Final assessment day
  ['Final group practice', 'Closing meditation', 'Practical exam: asana and alignment', 'Final theory exam', 'Practical exam: teaching'],
];
const SLOTS = [
  { startTime: '06:00', kind: 'PRACTICAL', minutes: 120 },
  { startTime: '08:30', kind: 'PRACTICAL', minutes: 60 },
  { startTime: '10:30', kind: 'PRACTICAL', minutes: 90 },
  { startTime: '14:00', kind: 'THEORY', minutes: 120 },
  { startTime: '16:30', kind: 'TEACHING', minutes: 90 },
] as const;

export const YTTC_200_TEMPLATE: TemplateLesson[] = PLAN.flatMap((titles, i) => SLOTS.map((slot, k) => ({ ...slot, dayNumber: DAYS[i]!, title: titles[k]! })));
