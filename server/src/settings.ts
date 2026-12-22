import type { Db } from './db'
import { config, EFFORTS, type Config, type Effort, type Env } from './env'
import { HttpError } from './http'

// Settings mentors can change on the dashboard. A saved value overrides the wrangler.jsonc default
// and survives deploys; clearing it goes back to the default. Model and effort changes apply to new
// conversations (each conversation keeps what it started with); limits apply right away.

export const MODEL_CHOICES = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', note: 'Best answers, highest cost' },
  { id: 'claude-sonnet-5-6', label: 'Claude Sonnet 5.6', note: 'Strong answers, half the price per token of Opus' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', note: 'The previous Sonnet, same price' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', note: 'Fastest and cheapest, simpler web tools' },
] as const

export const SETTING_KEYS = ['mentor_model', 'mentor_effort', 'daily_limit_usd', 'monthly_limit_usd'] as const
export type SettingKey = (typeof SETTING_KEYS)[number]

/** Checks a value from the dashboard and returns it as stored, or throws a message for the mentor. */
export function normalizeSetting(key: SettingKey, value: unknown): string {
  const text = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : ''
  switch (key) {
    case 'mentor_model':
      if (!MODEL_CHOICES.some(choice => choice.id === text)) {
        throw new HttpError(400, 'bad_setting', `Pick one of the listed models.`)
      }
      return text
    case 'mentor_effort':
      if (!EFFORTS.includes(text as Effort)) {
        throw new HttpError(400, 'bad_setting', `Effort must be one of: ${EFFORTS.join(', ')}.`)
      }
      return text
    case 'daily_limit_usd':
    case 'monthly_limit_usd': {
      const amount = Number(text)
      if (text === '' || !Number.isFinite(amount) || amount < 0 || amount > 10_000) {
        throw new HttpError(400, 'bad_setting', 'Limits must be a dollar amount from 0 to 10,000.')
      }
      return String(Math.round(amount * 100) / 100)
    }
  }
}

/** The wrangler.jsonc settings with the dashboard's saved values on top. */
export async function liveConfig(env: Env, db: Db): Promise<Config> {
  const settings = config(env)
  const saved = await db.getSettings()
  if (saved.mentor_model && MODEL_CHOICES.some(choice => choice.id === saved.mentor_model)) {
    settings.mentorModel = saved.mentor_model
  }
  if (saved.mentor_effort && EFFORTS.includes(saved.mentor_effort as Effort)) {
    settings.mentorEffort = saved.mentor_effort as Effort
  }
  if (saved.daily_limit_usd !== undefined && Number.isFinite(Number(saved.daily_limit_usd))) {
    settings.dailyLimitUsd = Number(saved.daily_limit_usd)
  }
  if (saved.monthly_limit_usd !== undefined && Number.isFinite(Number(saved.monthly_limit_usd))) {
    settings.monthlyLimitUsd = Number(saved.monthly_limit_usd)
  }
  return settings
}
