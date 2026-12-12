import { FIXED_CLASSES } from "./schedule";

/** The one coached class that runs at a fixed time; see ./schedule.ts. */
const MMA_CLASS = FIXED_CLASSES.find((c) => c.id === "mma-kickboxing")!;

export interface Program {
  slug: string;
  name: { en: string; ar: string };
  tagline: { en: string; ar: string };
  description: { en: string; ar: string };
}

export const PROGRAMS: Program[] = [
  {
    slug: "boxing",
    name: { en: "Boxing", ar: "بوكسينج" },
    tagline: { en: "Stance, footwork, hands.", ar: "وقفة، حركة أرجل، إيد." },
    description: {
      en: "Fundamentals to combinations on the bag — real technique, every station.",
      ar: "من الأساسيات للكومبينيشن على الشكاير — تكنيك حقيقي في كل محطة.",
    },
  },
  {
    slug: "kickboxing",
    name: { en: "Kickboxing", ar: "كيك بوكسينج" },
    tagline: { en: "Strikes and footwork.", ar: "ضربات وحركة أرجل." },
    description: {
      en: "Kicks, knees, and combinations layered onto a high-output conditioning base.",
      ar: "ركلات، ركب، وكومبينيشن فوق أساس كارديو قوي.",
    },
  },
  {
    slug: "mma",
    name: { en: "MMA", ar: "MMA" },
    // Derived, not copied. This line previously hardcoded "Sunday &
    // Tuesday, 9 PM." - the same fact src/data/schedule.ts owns and that
    // /classes renders, so a timetable change had to be made in two files
    // and one would eventually be missed. It also rendered differently
    // here than on /classes ("9 PM." vs "9:00 PM").
    tagline: {
      en: `${MMA_CLASS.days.en}, ${MMA_CLASS.display.en}`,
      ar: `${MMA_CLASS.days.ar}، ${MMA_CLASS.display.ar}`,
    },
    description: {
      en: "Striking and ground fundamentals in one class.",
      ar: "أساسيات الضرب والأرضي في كلاس واحد.",
    },
  },
  {
    slug: "kenpo",
    name: { en: "Kenpo", ar: "كينبو" },
    tagline: { en: "The 9th Round signature.", ar: "بصمة 9th Round." },
    description: {
      en: "Structured striking system — the discipline behind the circuit.",
      ar: "نظام ضرب متسلسل — الانضباط اللي وراء السيركت.",
    },
  },
  {
    slug: "strength",
    name: { en: "Strength", ar: "قوة" },
    tagline: { en: "Built to move, not just lift.", ar: "بتتحرك مش بس بترفع." },
    description: {
      en: "Functional strength stations built for full-body performance.",
      ar: "محطات قوة وظيفية لأداء الجسم كله.",
    },
  },
  {
    slug: "cardio",
    name: { en: "Cardio", ar: "كارديو" },
    tagline: { en: "No dead time.", ar: "مفيش وقت ضايع." },
    description: {
      en: "High-output conditioning between stations — keeps every round honest.",
      ar: "كارديو عالي بين المحطات — بيخلي كل راوند جد.",
    },
  },
];
