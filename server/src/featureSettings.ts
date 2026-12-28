import { z } from 'zod';
import { CredentialsSchema } from './contract.js';

export const GAME_FEATURE = 'games_catalog';
export const TELEPHONING_FEATURE = 'telephoning_course';
export const FeatureKeySchema = z.enum([GAME_FEATURE, TELEPHONING_FEATURE]);
export type FeatureKey = z.infer<typeof FeatureKeySchema>;
export const FEATURE_VALID_FOR_MS = 30_000;

export const TesterIdSchema = CredentialsSchema.shape.accountId.refine(
  (id) => id.trim() === id,
);
const settingsFields = {
  mode: z.enum(['off', 'testing', 'public']),
  androidEnabled: z.boolean().default(false),
  testAccountIds: z.array(TesterIdSchema).max(100).refine(
    (ids) => new Set(ids).size === ids.length,
  ),
};
export const FeatureEditSchema = z.object({
  ...settingsFields,
  expectedRevision: z.number().int().nonnegative().safe(),
}).strict();
export const FeatureSettingsSchema = z.object({
  ...settingsFields,
  revision: z.number().int().nonnegative().safe(),
  updatedAt: z.number().int().positive().safe().nullable(),
}).strict();
export type FeatureEdit = z.infer<typeof FeatureEditSchema>;
export type FeatureSettings = z.infer<typeof FeatureSettingsSchema>;
export const TesterRosterSchema = z.object({
  expectedRevision: z.number().int().nonnegative().safe(),
  accountIds: z.array(TesterIdSchema).max(200).refine(ids => new Set(ids).size === ids.length),
}).strict();
export type TesterRoster = { revision: number; accountIds: string[]; configured: boolean };
export const GLOBAL_TESTERS_KEY = 'global_testers';
export const initialFeatureSettings = (): FeatureSettings => ({
  mode: 'off', androidEnabled: false, testAccountIds: [], revision: 0, updatedAt: null,
});

export function featureAllowed(settings: FeatureSettings, accountId?: string): boolean {
  return settings.mode === 'public' ||
    (settings.mode === 'testing' && accountId !== undefined && settings.testAccountIds.includes(accountId));
}

export function nextFeatureSettings(revision: number, edit: FeatureEdit): FeatureSettings {
  return {
    mode: edit.mode,
    androidEnabled: edit.androidEnabled,
    testAccountIds: [...edit.testAccountIds],
    revision: revision + 1,
    updatedAt: Date.now(),
  };
}

export interface FeatureSettingsStore {
  exists(): Promise<boolean>;
  get(key: FeatureKey): Promise<FeatureSettings>;
  replace(key: FeatureKey, edit: z.input<typeof FeatureEditSchema>): Promise<FeatureSettings | null>;
  getTesterRoster(): Promise<TesterRoster>;
  replaceTesterRoster(edit: z.infer<typeof TesterRosterSchema>): Promise<TesterRoster | null>;
  getEffective(key: FeatureKey): Promise<FeatureSettings>;
  getEffectiveMany(keys: FeatureKey[]): Promise<Map<FeatureKey, FeatureSettings>>;
}

export class InMemoryFeatureSettingsStore implements FeatureSettingsStore {
  private rows = new Map<FeatureKey, FeatureSettings>();
  private roster: TesterRoster | null = null;
  checkpoint(): () => void {
    const before = structuredClone(this.rows);
    const roster = structuredClone(this.roster);
    return () => { this.rows = before; this.roster = roster; };
  }
  async exists() { return true; }
  async get(key: FeatureKey) {
    return structuredClone(this.rows.get(key) ?? initialFeatureSettings());
  }
  async replace(key: FeatureKey, edit: z.input<typeof FeatureEditSchema>) {
    const revision = this.rows.get(key)?.revision ?? 0;
    if (revision !== edit.expectedRevision) return null;
    const next = nextFeatureSettings(revision, FeatureEditSchema.parse(edit));
    this.rows.set(key, next);
    return structuredClone(next);
  }
  async getTesterRoster(): Promise<TesterRoster> {
    return structuredClone(this.roster ?? {
      revision: [...this.rows.values()].reduce((sum, row) => sum + row.revision, 0), configured: false,
      accountIds: [...new Set([...this.rows.values()].flatMap(row => row.testAccountIds))],
    });
  }
  async replaceTesterRoster(edit: z.infer<typeof TesterRosterSchema>) {
    const revision = this.roster?.revision ?? [...this.rows.values()].reduce((sum, row) => sum + row.revision, 0);
    if (revision !== edit.expectedRevision) return null;
    this.roster = { configured: true, revision: edit.expectedRevision + 1, accountIds: [...edit.accountIds] };
    return structuredClone(this.roster);
  }
  async getEffective(key: FeatureKey): Promise<FeatureSettings> {
    const settings = this.rows.get(key) ?? initialFeatureSettings();
    return structuredClone(this.roster ? {
      ...settings, testAccountIds: this.roster.accountIds, revision: settings.revision + this.roster.revision,
    } : settings);
  }
  async getEffectiveMany(keys: FeatureKey[]): Promise<Map<FeatureKey, FeatureSettings>> {
    const roster = this.roster;
    return new Map(keys.map(key => {
      const settings = this.rows.get(key) ?? initialFeatureSettings();
      return [key, structuredClone(roster ? {
        ...settings, testAccountIds: roster.accountIds, revision: settings.revision + roster.revision,
      } : settings)];
    }));
  }
}
