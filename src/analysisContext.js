/**
 * analysisContext.js — assembles the data snapshot sent to Claude on the
 * Analysis page.
 *
 * Deliberately an ALLOWLIST, not a reuse of backup.js's buildBackup() (which
 * only excludes personal.sync.* — it would still include the PIN hash and,
 * once the Claude/Google Translate keys exist, both API keys too). Picking
 * fields explicitly means a new sensitive field added later to e.g.
 * FIN_DATA.settings is excluded by default here, not leaked by default —
 * notably `fin.settings` is never spread, only `currency` is picked out of
 * it, since that object is where `translateApiKey` lives.
 *
 * Excluded entirely: KEYS.PIN_HASH, KEYS.SETTINGS (holds the Claude key
 * itself), everything under personal.sync.* (Drive OAuth tokens).
 */

import { loadJSON, KEYS } from './storage.js'

export async function buildAnalysisContext() {
  const [
    fin,
    nutLogs, nutWeights, nutTargets, nutFoods, nutMeals,
    ttEvents,
    gymSessions, gymExercises, gymSports,
    goalsActive, goalsArchive, badges,
  ] = await Promise.all([
    loadJSON(KEYS.FIN_DATA, null),
    loadJSON(KEYS.NUT_LOGS, {}),
    loadJSON(KEYS.NUT_WEIGHTS, {}),
    loadJSON(KEYS.NUT_TARGETS, {}),
    loadJSON(KEYS.NUT_FOODS, []),
    loadJSON(KEYS.NUT_MEALS, []),
    loadJSON(KEYS.TT_EVENTS, []),
    loadJSON(KEYS.GYM_SESSIONS, []),
    loadJSON(KEYS.GYM_EXERCISES, []),
    loadJSON(KEYS.GYM_SPORTS, []),
    loadJSON(KEYS.GOALS_ACTIVE, []),
    loadJSON(KEYS.GOALS_ARCHIVE, []),
    loadJSON(KEYS.BADGES, []),
  ])

  return {
    generatedAt: new Date().toISOString(),
    finance: fin ? {
      transactions: fin.transactions,
      categories: fin.categories,
      budgets: fin.budgets,
      savings: fin.savings,
      debts: fin.debts,
      bills: fin.bills,
      assets: fin.assets,
      currency: fin.settings?.currency,
    } : null,
    nutrition: {
      logs: nutLogs,
      weights: nutWeights,
      targets: nutTargets,
      foods: nutFoods,
      savedMeals: nutMeals,
    },
    timetable: { events: ttEvents },
    gym: { sessions: gymSessions, exercises: gymExercises, sports: gymSports },
    goals: { active: goalsActive, archive: goalsArchive, badges },
  }
}
