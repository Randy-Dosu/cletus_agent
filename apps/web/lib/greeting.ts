import { translate, type Lang } from "./i18n";

const NAMED = ["chat.welcomeMorning", "chat.welcomeAfternoon", "chat.welcomeEvening", "chat.welcomeNight"] as const;
const GUEST = ["chat.welcomeGuestMorning", "chat.welcomeGuestAfternoon", "chat.welcomeGuestEvening", "chat.welcomeGuestNight"] as const;

/** Use the viewer's local clock, not the server's timezone, for the chat welcome. */
export function chatWelcome(now: Date, displayName: string | null, lang: Lang): string {
  const hour = now.getHours();
  const period = hour < 5 || hour >= 22 ? 3 : hour < 12 ? 0 : hour < 17 ? 1 : 2;
  const name = displayName?.trim();
  return name ? translate(lang, NAMED[period], { name }) : translate(lang, GUEST[period]);
}
