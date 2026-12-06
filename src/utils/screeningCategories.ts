export type LevelTheme = {
  cardBorder: string;
  iconBg: string;
  iconColor: string;
  badgeBg: string;
  badgeBorder: string;
  badgeText: string;
  boxBg: string;
  boxBorder: string;
  khLabel: string;
  enLabel: string;
  textColor: string;
};

export type CvdTheme = {
  bgClass: string;
  textClass: string;
  borderClass: string;
  khLabel: string;
  enLabel: string;
};

export function getCvdTheme(band?: string | null): CvdTheme {
  const b = (band || "<5%").toLowerCase();

  if (b.includes("5_to_10") || b.includes("5%") || b.includes("5 -")) {
    return {
      khLabel: "ហានិភ័យស្រាល",
      enLabel: "Mild Risk (5-10%)",
      bgClass: "bg-teal-50",
      textClass: "text-teal-700",
      borderClass: "border-teal-200",
    };
  }
  if (b.includes("10_to_20") || b.includes("10%") || b.includes("10 -")) {
    return {
      khLabel: "ហានិភ័យមធ្យម",
      enLabel: "Moderate Risk (10-20%)",
      bgClass: "bg-amber-50",
      textClass: "text-amber-700",
      borderClass: "border-amber-200",
    };
  }
  if (b.includes("20_to_30") || b.includes("20%") || b.includes("20 -")) {
    return {
      khLabel: "ហានិភ័យខ្ពស់",
      enLabel: "High Risk (20-30%)",
      bgClass: "bg-orange-50",
      textClass: "text-orange-700",
      borderClass: "border-orange-200",
    };
  }
  if (b.includes(">=30") || b.includes("30%") || b.includes("very_high")) {
    return {
      khLabel: "ហានិភ័យខ្ពស់ខ្លាំង",
      enLabel: "Very High Risk (≥30%)",
      bgClass: "bg-rose-50",
      textClass: "text-rose-700",
      borderClass: "border-rose-200",
    };
  }

  return {
    khLabel: "ហានិភ័យទាប",
    enLabel: "Low Risk (<5%)",
    bgClass: "bg-emerald-50",
    textClass: "text-emerald-700",
    borderClass: "border-emerald-200",
  };
}

export function getBmiTheme(
  bmi: number | null | undefined,
  cat?: string | null,
): LevelTheme {
  const c = (cat || "").toLowerCase();
  const val = bmi ?? 0;

  if (c.includes("under") || (val > 0 && val < 18.5)) {
    return {
      cardBorder: "border-amber-400",
      iconBg: "bg-amber-100",
      iconColor: "text-amber-700",
      badgeBg: "bg-amber-100",
      badgeBorder: "border-amber-400",
      badgeText: "text-amber-900",
      boxBg: "bg-amber-50/70",
      boxBorder: "border-amber-200",
      khLabel: "ស្គម",
      enLabel: "Underweight",
      textColor: "text-amber-700",
    };
  }
  if (c.includes("obese") || val >= 27.5) {
    return {
      cardBorder: "border-rose-400",
      iconBg: "bg-rose-100",
      iconColor: "text-rose-700",
      badgeBg: "bg-rose-100",
      badgeBorder: "border-rose-400",
      badgeText: "text-rose-900",
      boxBg: "bg-rose-50/70",
      boxBorder: "border-rose-200",
      khLabel: "លើសទម្ងន់ខ្លាំង",
      enLabel: "Obese",
      textColor: "text-rose-700",
    };
  }
  if (c.includes("over") || (val >= 23 && val < 27.5)) {
    return {
      cardBorder: "border-amber-400",
      iconBg: "bg-amber-100",
      iconColor: "text-amber-700",
      badgeBg: "bg-amber-100",
      badgeBorder: "border-amber-400",
      badgeText: "text-amber-900",
      boxBg: "bg-amber-50/70",
      boxBorder: "border-amber-200",
      khLabel: "លើសទម្ងន់ស្រាល",
      enLabel: "Overweight",
      textColor: "text-amber-700",
    };
  }
  return {
    cardBorder: "border-emerald-400",
    iconBg: "bg-emerald-100",
    iconColor: "text-emerald-700",
    badgeBg: "bg-emerald-100",
    badgeBorder: "border-emerald-400",
    badgeText: "text-emerald-900",
    boxBg: "bg-emerald-50/70",
    boxBorder: "border-emerald-200",
    khLabel: "ទម្ងន់សមស្រប",
    enLabel: "Normal",
    textColor: "text-emerald-700",
  };
}

export function getBpTheme(cat?: string | null): LevelTheme {
  const c = (cat || "").toLowerCase();

  if (c.includes("optimal") || c.includes("ideal")) {
    return {
      cardBorder: "border-emerald-500",
      iconBg: "bg-emerald-100",
      iconColor: "text-emerald-700",
      badgeBg: "bg-emerald-100",
      badgeBorder: "border-emerald-500",
      badgeText: "text-emerald-900",
      boxBg: "bg-emerald-50/70",
      boxBorder: "border-emerald-200",
      khLabel: "ល្អឥតខ្ចោះ",
      enLabel: "Optimal",
      textColor: "text-emerald-700",
    };
  }
  if (c === "normal") {
    return {
      cardBorder: "border-teal-400",
      iconBg: "bg-teal-100",
      iconColor: "text-teal-700",
      badgeBg: "bg-teal-100",
      badgeBorder: "border-teal-400",
      badgeText: "text-teal-900",
      boxBg: "bg-teal-50/70",
      boxBorder: "border-teal-200",
      khLabel: "ធម្មតា",
      enLabel: "Normal",
      textColor: "text-teal-700",
    };
  }
  if (c.includes("high_normal") || c.includes("normal_systolic") || c.includes("normal systolic")) {
    return {
      cardBorder: "border-yellow-400",
      iconBg: "bg-yellow-100",
      iconColor: "text-yellow-700",
      badgeBg: "bg-yellow-100",
      badgeBorder: "border-yellow-400",
      badgeText: "text-yellow-900",
      boxBg: "bg-yellow-50/70",
      boxBorder: "border-yellow-200",
      khLabel: "ធម្មតាកម្រិតខ្ពស់",
      enLabel: "High Normal",
      textColor: "text-yellow-700",
    };
  }
  if (
    c.includes("grade_1") ||
    c.includes("isolated_systolic") ||
    c.includes("mild")
  ) {
    return {
      cardBorder: "border-orange-400",
      iconBg: "bg-orange-100",
      iconColor: "text-orange-700",
      badgeBg: "bg-orange-100",
      badgeBorder: "border-orange-400",
      badgeText: "text-orange-900",
      boxBg: "bg-orange-50/70",
      boxBorder: "border-orange-200",
      khLabel: "លើសសម្ពាធឈាមកម្រិត១",
      enLabel: "Grade 1 HTN",
      textColor: "text-orange-700",
    };
  }
  if (c.includes("grade_2") || c.includes("moderate")) {
    return {
      cardBorder: "border-orange-500",
      iconBg: "bg-orange-200",
      iconColor: "text-orange-800",
      badgeBg: "bg-orange-200",
      badgeBorder: "border-orange-500",
      badgeText: "text-orange-900",
      boxBg: "bg-orange-100/70",
      boxBorder: "border-orange-300",
      khLabel: "លើសសម្ពាធឈាមកម្រិត២",
      enLabel: "Grade 2 HTN",
      textColor: "text-orange-800",
    };
  }
  if (
    c.includes("grade_3") ||
    c.includes("crisis") ||
    c.includes("severe") ||
    c.includes("emergency")
  ) {
    return {
      cardBorder: "border-red-600",
      iconBg: "bg-red-100",
      iconColor: "text-red-700",
      badgeBg: "bg-red-100",
      badgeBorder: "border-red-600",
      badgeText: "text-red-900",
      boxBg: "bg-red-50/70",
      boxBorder: "border-red-200",
      khLabel: "កម្រិតសង្គ្រោះបន្ទាន់",
      enLabel: "Grade 3 / Crisis",
      textColor: "text-red-700",
    };
  }
  return {
    cardBorder: "border-slate-300",
    iconBg: "bg-slate-100",
    iconColor: "text-slate-600",
    badgeBg: "bg-slate-100",
    badgeBorder: "border-slate-300",
    badgeText: "text-slate-800",
    boxBg: "bg-slate-50",
    boxBorder: "border-slate-200",
    khLabel: "មិនមានទិន្នន័យ",
    enLabel: "Not Recorded",
    textColor: "text-slate-700",
  };
}

export function getGlucoseTheme(
  cat?: string | null,
  hasValue = true,
): LevelTheme {
  const c = (cat || "").toLowerCase();

  if (!hasValue || !c || c.includes("not_measured") || c.includes("none")) {
    return {
      cardBorder: "border-slate-300",
      iconBg: "bg-slate-100",
      iconColor: "text-slate-600",
      badgeBg: "bg-slate-100",
      badgeBorder: "border-slate-300",
      badgeText: "text-slate-800",
      boxBg: "bg-slate-50",
      boxBorder: "border-slate-200",
      khLabel: "មិនបានវាស់",
      enLabel: "Not Measured",
      textColor: "text-slate-700",
    };
  }
  if (c === "normal" || c.includes("normal")) {
    return {
      cardBorder: "border-emerald-400",
      iconBg: "bg-emerald-100",
      iconColor: "text-emerald-700",
      badgeBg: "bg-emerald-100",
      badgeBorder: "border-emerald-400",
      badgeText: "text-emerald-900",
      boxBg: "bg-emerald-50/70",
      boxBorder: "border-emerald-200",
      khLabel: "ជាតិស្ករធម្មតា",
      enLabel: "Normal Range",
      textColor: "text-emerald-700",
    };
  }
  if (c.includes("pre") || c.includes("impaired") || c.includes("borderline")) {
    return {
      cardBorder: "border-amber-400",
      iconBg: "bg-amber-100",
      iconColor: "text-amber-700",
      badgeBg: "bg-amber-100",
      badgeBorder: "border-amber-400",
      badgeText: "text-amber-900",
      boxBg: "bg-amber-50/70",
      boxBorder: "border-amber-200",
      khLabel: "ប្រឈមទឹកនោមផ្អែម",
      enLabel: "Prediabetes",
      textColor: "text-amber-700",
    };
  }
  if (
    c.includes("diabet") ||
    c.includes("elevated") ||
    c.includes("suspect") ||
    c.includes("high")
  ) {
    return {
      cardBorder: "border-rose-500",
      iconBg: "bg-rose-100",
      iconColor: "text-rose-700",
      badgeBg: "bg-rose-100",
      badgeBorder: "border-rose-400",
      badgeText: "text-rose-900",
      boxBg: "bg-rose-50/70",
      boxBorder: "border-rose-200",
      khLabel: "ជាតិស្ករខ្ពស់",
      enLabel: "Diabetes / High",
      textColor: "text-rose-700",
    };
  }
  return {
    cardBorder: "border-slate-300",
    iconBg: "bg-slate-100",
    iconColor: "text-slate-600",
    badgeBg: "bg-slate-100",
    badgeBorder: "border-slate-300",
    badgeText: "text-slate-800",
    boxBg: "bg-slate-50",
    boxBorder: "border-slate-200",
    khLabel: "បានវាស់រួច",
    enLabel: "Recorded",
    textColor: "text-slate-700",
  };
}