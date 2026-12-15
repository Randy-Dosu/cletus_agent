import { translate, type Lang } from "./i18n";

const NAMED = ["chat.welcomeMorning", "chat.welcomeAfternoon", "chat.welcomeEvening", "chat.welcomeNight"] as const;
const GUEST = ["chat.welcomeGuestMorning", "chat.welcomeGuestAfternoon", "chat.welcomeGuestEvening", "chat.welcomeGuestNight"] as const;

/** Respect the account's timezone (used elsewhere for reminders); fall back to device time. */
export function chatWelcome(now: Date, displayName: string | null, lang: Lang, timezone?: string | null): string {
  let hour = now.getHours();
  if (timezone) {
    try {
      hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", hourCycle: "h23" }).format(now));
    } catch {
      // An outdated or invalid account timezone should not break the chat screen.
    }
  }
  const period = hour < 5 || hour >= 22 ? 3 : hour < 12 ? 0 : hour < 17 ? 1 : 2;
  const name = displayName?.trim();
  return name ? translate(lang, NAMED[period], { name }) : translate(lang, GUEST[period]);
}
