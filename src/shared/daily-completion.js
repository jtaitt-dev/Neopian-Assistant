import { getDailyStatus, getNeopianDateKey, isAllowedNeopetsPageUrl } from "./validation.js";

export const DAILY_COMPLETION_TIMEOUT_MS = 120_000;

const completionRules = {
  "/winter/adventcalendar.phtml": {
    id: "daily-advent-calendar",
    region: "#adventCollectButton",
    control: "#adventCollectButton",
    label: /^collect my prize!+$/i,
    result: /^view today['’]s prize$/i,
  },
  "/faerieland/springs.phtml": {
    id: "daily-healing-springs",
    region: "#container__2020",
    control: 'form[action="springs.phtml"] input[type="submit"]',
    label: /^heal my pets!?$/i,
    result:
      /\b(?:all (?:of )?your neopets gain [\w -]+ hit points|regains? (?:their|his|her) hit points,? and is not hungry any more|is fully healed!|all your neopets have their health completely restored|appears in her hand\. she hands it to you)/i,
  },
  "/jelly/jelly.phtml": {
    id: "daily-giant-jelly",
    region: "#container__2020",
    control: 'form[action="jelly.phtml"] input[type="submit"]',
    label: /^grab some jelly!?$/i,
    result: /\byou take some [^!?.]{1,100}!+\s*congratulations!/i,
  },
  "/prehistoric/omelette.phtml": {
    id: "daily-giant-omelette",
    region: "#GiantOmeletteContent",
    control: "button",
    label: /^grab some omelette!?$/i,
    result: /\byou manage to take a slice\b/i,
  },
  "/pirates/anchormanagement.phtml": {
    id: "daily-anchor-management",
    region: "#krawk-island",
    control: "#btn-fire",
    result:
      /(?:the krawken leaves behind|scurrying away, the krawken leaves you|the krawken happened to drop|the krawken['’]s left you a memento|the krawken retreats in a hurry, leaving behind|a parting gift from the krawken):/i,
  },
};

export function dailyCompletionRule(url) {
  if (!isAllowedNeopetsPageUrl(url)) return null;
  const path = new URL(url).pathname;
  return Object.hasOwn(completionRules, path) ? completionRules[path] : null;
}

export function recordDailyClaim(data, item, timestamp = Date.now()) {
  const previous = data.state[item.id];
  if (getDailyStatus(item, previous, timestamp).complete) return false;
  const dateKey = getNeopianDateKey(new Date(timestamp));
  const completed = previous?.dateKey === dateKey ? previous.completed + 1 : 1;
  data.state[item.id] = { completed, lastCompleted: timestamp, dateKey };
  data.history.unshift({ itemId: item.id, timestamp });
  data.history = data.history.slice(0, 100);
  return true;
}
