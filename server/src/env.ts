import { isTimeZone } from './time'

export interface Env {
  DB: D1Database
  // Static files in public/, including the extension's newest build.
  ASSETS?: Fetcher
  ANTHROPIC_API_KEY: string
  // Tests point these at local mocks; leave unset in production.
  ANTHROPIC_BASE_URL?: string
  GITHUB_API_URL?: string
  MENTOR_GITHUB_LOGINS?: string
  // Members of this GitHub org can sign in as students without a mentor adding them.
  GITHUB_ORG?: string
  MENTOR_MODEL?: string
  MENTOR_EFFORT?: string
  SCREEN_MODEL?: string
  DAILY_LIMIT_USD?: string
  MONTHLY_LIMIT_USD?: string
  MAX_CONTEXT_TOKENS?: string
  RETENTION_DAYS?: string
  ALERT_WEBHOOK_URL?: string
  // When spending days and months start, as an IANA time zone. Default America/New_York.
  TIME_ZONE?: string
  // Lets a roster user sign in by name without GitHub. Honored only on localhost, for development.
  DEV_LOGIN_ENABLED?: string
}

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'

export interface Config {
  mentorModel: string
  mentorEffort: Effort
  screenModel: string
  dailyLimitUsd: number
  monthlyLimitUsd: number
  maxContextTokens: number
  retentionDays: number
  mentorLogins: Set<string>
  githubOrg: string | null
  timeZone: string
  githubApiUrl: string
}

export const EFFORTS: readonly Effort[] = ['low', 'medium', 'high', 'xhigh', 'max']

function numberOr(value: string | undefined, fallback: number): number {
  const parsed = Number(value)
  return value !== undefined && value.trim() !== '' && Number.isFinite(parsed) ? parsed : fallback
}

export function config(env: Env): Config {
  const effort = (env.MENTOR_EFFORT ?? '').trim() as Effort
  return {
    mentorModel: env.MENTOR_MODEL?.trim() || 'claude-sonnet-5-6',
    mentorEffort: EFFORTS.includes(effort) ? effort : 'medium',
    screenModel: env.SCREEN_MODEL?.trim() || 'claude-haiku-5-5',
    dailyLimitUsd: numberOr(env.DAILY_LIMIT_USD, 2),
    monthlyLimitUsd: numberOr(env.MONTHLY_LIMIT_USD, 100),
    maxContextTokens: numberOr(env.MAX_CONTEXT_TOKENS, 250_000),
    retentionDays: numberOr(env.RETENTION_DAYS, 365),
    mentorLogins: new Set(
      (env.MENTOR_GITHUB_LOGINS ?? '')
        .split(',')
        .map(login => login.trim().toLowerCase())
        .filter(Boolean),
    ),
    githubOrg: env.GITHUB_ORG?.trim() || null,
    timeZone: env.TIME_ZONE?.trim() && isTimeZone(env.TIME_ZONE.trim()) ? env.TIME_ZONE.trim() : 'America/New_York',
    githubApiUrl: (env.GITHUB_API_URL?.trim() || 'https://api.github.com').replace(/\/+$/, ''),
  }
}
