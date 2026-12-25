/**
 * Every sentence a member reads in Athlete Mode, in one place, so an Arabic
 * version can follow without touching components.
 *
 * Voice: a good coach. Short, direct, warm. No guilt, no jargon. "Fight name"
 * is the member-facing word for the display name.
 */

const NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** 1 -> 1st, 12 -> 12th, 23 -> 23rd. */
export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}

/** "5 January", with the year only when it is not this one. */
export function day(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}

/** "14:05" for today, "5 January, 14:05" for any other day. */
export function moment(date: Date, now: Date = new Date()): string {
  const time = date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return date.toDateString() === now.toDateString() ? time : `${day(date.toISOString(), now)}, ${time}`;
}

export const copy = {
  appName: "9th Round",
  tabs: { home: "Home", compete: "Compete", rank: "Rank", me: "Me" },
  nav: "Main",
  staffArea: "Staff area",
  notifications: (unread: number) => (unread > 0 ? `Notifications, ${unread} new` : "Notifications"),
  loading: "Loading",
  retry: "Try again",
  you: "you",
  unknown: "–",

  stale: "We could not refresh this page. Showing your last update.",
  notRefreshed: (when: string) => `Not refreshed. Last updated ${when}.`,
  offline: "You are offline. Showing your last update.",
  failed: (what: string) => `We could not load ${what}.`,

  home: {
    welcome: "Welcome to your corner.",
    fightingAs: (name: string) => `Fighting as ${name}`,
    failedMove: "We could not load your competitions.",
    tape: "Tale of the tape",
    points: "Points this season",
    rank: "Season rank",
    competitions: "Competitions joined",
    around: "Around you",
    offer: "Latest offer",
    more: (count: number) => `${plural(count, "more competition", "more competitions")} you are in`,
    alsoOpen: (count: number) => `${plural(count, "competition", "competitions")} open to join`,
  },

  move: {
    name: { title: "Pick your fight name", text: "It is the only name other members see on the standings. You need one before you compete.", button: "Choose my name" },
    rejected: { title: "Check your result with a coach", text: (title: string) => `Your ${title} result was not approved.`, note: (note: string) => `The note says: ${note}`, button: "See the competition" },
    findCoach: { text: "Find any competition coach and give them your fight name.", button: "See the rules" },
    waiting: { text: (value: string) => `Your ${value} is in. It counts once it is reviewed.`, button: "See the standings" },
    ranked: { text: (rank: number, value: string) => `You are ${ordinal(rank)} with ${value}.`, noRank: (value: string) => `Your ${value} is approved.`, button: "See the standings" },
    upcoming: { text: (date: string, isPast: boolean) => (isPast ? "You are in. It starts soon." : `You are in. It starts ${date}.`), button: "See the rules" },
    join: { text: (date: string) => `Registration closes ${date}.`, button: "Join this competition" },
    none: { title: "Between rounds", text: "No competition is open right now. We will notify you when registration opens.", button: "See my record" },
  },

  gap: {
    top: "You hold the top spot.",
    sharedTop: "You share the top spot.",
    more: (amount: string, rank: number) => `${capital(amount)} and you are level with ${ordinal(rank)}.`,
  },
  amountMore: (count: number, unit: string) => `${NUMBER_WORDS[count] ?? count} more ${unit}`,
  amountFewer: (count: number, unit: string) => `${NUMBER_WORDS[count] ?? count} fewer ${unit}`,
  amountLess: (amount: string) => `${amount} less`,
  amountFaster: (amount: string) => `${amount} faster`,
  amountLonger: (amount: string) => `${amount} longer`,
  seconds: (count: number) => plural(count, "second", "seconds"),

  round: {
    label: (round: number) => `Round ${round} of 9`,
    before: (date: string) => `Starts ${date}`,
    after: "Final bell",
    daysLeft: (days: number) => plural(days, "day left", "days left"),
    ends: (date: string) => `ends ${date}`,
  },

  scoring: {
    fastest: "Fastest time wins",
    longest: "Longest time wins",
    most: (unit: string) => `Most ${unit} wins`,
    fewest: (unit: string) => `Fewest ${unit} wins`,
    highest: (unit: string) => `Highest result wins, in ${unit}`,
    lowest: (unit: string) => `Lowest result wins, in ${unit}`,
  },

  compete: {
    title: "Compete",
    tabs: { open: "Open", mine: "Mine", finished: "Finished" },
    runs: (from: string, to: string) => `Runs ${from} to ${to}.`,
    closes: (date: string) => `Registration closes ${date}`,
    joined: (date: string) => `Joined ${date}`,
    competingFor: (branch: string) => `Competing for ${branch}`,
    details: "See the rules",
    standings: "See the standings",
    notAccepted: "Not accepted",
    emptyOpen: { title: "Nothing is open right now", text: "You will get a notification when registration opens." },
    emptyMine: { title: "No competitions yet", text: "Join one from Open and it shows here." },
    emptyFinished: { title: "Nothing finished yet", text: "When a competition ends, its final standings stay here." },
    what: "the competitions",
    noBranch: "Your login has no branch yet. Ask your branch's front desk to set it.",
    joinedNotice: (title: string) => `You are in "${title}". Go to any competition coach to record your result.`,
    refusedNotice: (title: string, reason: string | null) => `Your request for "${title}" was not accepted: ${reason ?? "you are not eligible."}`,
  },

  detail: {
    back: "All competitions",
    rules: "The rules",
    scored: "How it is scored",
    runs: "Runs",
    registration: "Registration",
    who: "Who can enter",
    everyone: "Open to everyone",
    minimumAge: (age: string) => `From age ${age}`,
    maximumAge: (age: string) => `Up to age ${age}`,
    how: "A competition coach records your result. It counts once it is reviewed.",
    missing: "This competition is not available to you.",
    what: "this competition",
    standings: "Standings",
    fullStandings: "See the full standings",
    you: "Your result",
    whatResult: "your result",
    whatEntry: "whether you can join",
    range: (from: string, to: string) => `${from} to ${to}`,
  },

  rank: {
    title: "Rank",
    competition: "Competition",
    views: { competition: "Competition", season: "This season" },
    empty: { title: "No approved results yet", text: "The standings start with the first result a coach records and the gym approves." },
    emptySeason: { title: "No season points yet", text: "Points come from approved competition results." },
    none: { title: "No competitions yet", text: "Standings show here once a competition is running." },
    showAll: "Show everyone",
    showLess: "Show less",
    foot: "Approved results only. Names are fight names.",
    seasonFoot: "Season points are private. You see only your own.",
    points: (points: number) => plural(points, "point", "points"),
    what: "the standings",
  },

  me: {
    changeName: "Change fight name",
    nameTitle: "Fight name",
    nameLabel: "Fight name",
    nameHelp: "The only name other members see on the standings.",
    namePlaceholder: "Iron Fist",
    saveName: "Save my name",
    cancel: "Cancel",
    nameSaved: "Fight name saved.",
    findCompetition: "Find a competition",
    record: "Fight record",
    emptyRecord: { title: "Your record starts with one result", text: "Join a competition, then a coach records your result here." },
    offers: "Offers and discounts",
    offersSwitch: "Send me 9th Round offers and discounts",
    noOffers: "No offers right now. New ones appear in your notifications.",
    frontDesk: "Message the front desk",
    whatsapp: "WhatsApp",
    signOut: "Sign out",
    whatName: "your fight name",
    whatRecord: "your record",
    whatOffers: "your offer settings",
  },

  notificationsPage: {
    title: "Notifications",
    empty: { title: "Nothing new right now", text: "New competitions, news and offers show here." },
    what: "your notifications",
  },

  resultStatus: { pending: "In review", approved: "Approved", rejected: "Not approved", correction_pending: "In review" },
} as const;
