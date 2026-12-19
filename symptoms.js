// Everything you can log in the "How do you feel" part of the log sheet, grouped so the list is easy to scan.
// Each item is stored by its name in a day's `symptoms` list, so names must stay unique and never be renamed
// (older entries keep working). `single: true` groups allow one pick, like a scale.
export const SYMPTOM_GROUPS = [
  {
    id: "mood", title: "Mood", grid: true,
    items: [
      ["Happy", "😊"], ["Confident", "😎"], ["Calm", "😌"], ["Energetic", "⚡"], ["Excited", "🤩"], ["Loving", "🥰"],
      ["Playful", "😜"], ["Grateful", "🙏"], ["Motivated", "💪"], ["Focused", "🎯"], ["Social", "🗣️"], ["Creative", "🎨"],
      ["PMS", "🌩️"], ["Mood swings", "🎢"], ["Irritable", "😤"], ["Anxious", "😰"], ["Stressed", "😫"], ["Tired", "😴"],
      ["Sensitive", "🥺"], ["Numb", "😶"], ["Sad", "😢"], ["Angry", "😠"], ["Overwhelmed", "🤯"], ["Lonely", "🫥"],
      ["Emotional", "😭"], ["Restless", "😣"], ["Unmotivated", "🫠"], ["Foggy", "🌫️"],
    ],
  },
  {
    id: "sexDrive", title: "Sex drive", single: true,
    items: [["No sex drive", "🧊"], ["Low sex drive", "🌙"], ["Normal sex drive", "🙂"], ["High sex drive", "🔥"], ["Very high sex drive", "💥"]],
  },
  {
    id: "pain", title: "Pain",
    items: [
      ["Cramps", "🌀"], ["Headache", "🤕"], ["Migraine", "💢"], ["Tender breasts", "🍈"], ["Lower back pain", "🦴"], ["Back pain", "🔙"],
      ["Ovulation pain", "📍"], ["Pelvic pain", "⚠️"], ["Pain during sex", "💔"], ["Joint pain", "🦵"], ["Muscle aches", "🦾"],
      ["Neck pain", "🧣"], ["Leg pain", "🦿"], ["Stomach ache", "🤢"],
    ],
  },
  {
    id: "body", title: "Symptoms",
    items: [
      ["Bloating", "🎈"], ["Spotting", "🩸"], ["Nausea", "🤮"], ["Dizziness", "😵‍💫"], ["Fatigue", "🪫"], ["Hot flashes", "🥵"],
      ["Chills", "🥶"], ["Sick", "🤒"], ["Cold or flu", "🤧"], ["Fever", "🌡️"], ["Water retention", "💧"], ["Swollen hands or feet", "🖐️"],
      ["Breast swelling", "🫧"], ["Vaginal itching", "🌾"], ["Vaginal dryness", "🏜️"], ["Frequent urination", "🚻"],
      ["Hair loss", "🪮"], ["Greasy hair", "💇"], ["Heart racing", "💓"], ["Shortness of breath", "🫁"],
    ],
  },
  {
    id: "flow", title: "Period flow", single: true,
    items: [["Light flow", "💧"], ["Medium flow", "💧💧"], ["Heavy flow", "💧💧💧"], ["Very heavy flow", "🌊"]],
  },
  {
    id: "period", title: "Period extras",
    items: [["Clots", "🟥"], ["Brown blood", "🟤"], ["Leaking", "🫗"], ["Period underwear", "🩲"], ["Tampon", "🧷"], ["Pad", "🩹"], ["Menstrual cup", "🥤"]],
  },
  {
    id: "discharge", title: "Discharge", single: true,
    items: [["No discharge", "⚪"], ["Sticky", "🍯"], ["Creamy", "🥛"], ["Watery", "💦"], ["Egg white", "🥚"], ["Unusual discharge", "❗"]],
  },
  {
    id: "skin", title: "Skin",
    items: [
      ["Good skin", "✨"], ["Glowing skin", "🌟"], ["Oily skin", "🫒"], ["Dry skin", "🍂"], ["Acne", "🔴"], ["Chin breakout", "📌"],
      ["Itchy skin", "🪶"], ["Rash", "🔺"], ["Sensitive skin", "🌸"], ["Dark circles", "🐼"],
    ],
  },
  {
    id: "digestion", title: "Digestion and appetite",
    items: [
      ["Constipation", "🧱"], ["Diarrhea", "🚽"], ["Gas", "💨"], ["Heartburn", "🔥"], ["Indigestion", "🥴"],
      ["Increased appetite", "🍽️"], ["Low appetite", "🥄"], ["Sweet cravings", "🍫"], ["Salty cravings", "🥨"], ["Carb cravings", "🍝"],
    ],
  },
  {
    id: "sleep", title: "Sleep",
    items: [
      ["Slept well", "🛌"], ["Poor sleep", "😩"], ["Insomnia", "🦉"], ["Restless sleep", "🔄"], ["Night sweats", "🛏️"],
      ["Vivid dreams", "🌈"], ["Woke up early", "⏰"], ["Napped", "💤"],
    ],
  },
  {
    id: "activity", title: "Activity",
    items: [["Workout", "🏋️"], ["Running", "🏃"], ["Walking", "🚶"], ["Yoga", "🧘"], ["Swimming", "🏊"], ["Cycling", "🚴"], ["Rest day", "🛋️"]],
  },
  {
    id: "life", title: "Life and medicine",
    items: [
      ["Alcohol", "🍷"], ["Caffeine", "☕"], ["Late night", "🌃"], ["Travel", "✈️"], ["Jet lag", "🕰️"], ["Busy day", "📅"],
      ["Painkillers", "💊"], ["Antibiotics", "🧪"], ["Vitamins", "🍊"], ["Morning-after pill", "⏱️"], ["Doctor visit", "🩺"],
    ],
  },
];

// Look up any logged name. Names not in the library (from older versions) still display, with a plain dot.
export const SYMPTOM_INDEX = new Map(SYMPTOM_GROUPS.flatMap((group) => group.items.map(([name, emoji]) => [name, { name, emoji, group: group.id }])));

export const symptomEmoji = (name) => SYMPTOM_INDEX.get(name)?.emoji ?? "•";
