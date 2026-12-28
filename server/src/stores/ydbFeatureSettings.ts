import ydbSdk from 'ydb-sdk';
import {
  FeatureEditSchema, FeatureSettingsSchema, initialFeatureSettings, nextFeatureSettings,
  FeatureKeySchema, GLOBAL_TESTERS_KEY, TesterRosterSchema,
  type FeatureKey, type FeatureSettings, type FeatureSettingsStore, type TesterRoster,
} from '../featureSettings.js';
import { z } from 'zod';
import { atomicQuery, query, TypedValues as T } from '../ydb.js';

export class YdbFeatureSettingsStore implements FeatureSettingsStore {
  private ready = false;
  async exists(): Promise<boolean> {
    if (this.ready) return true;
    try {
      await query('SELECT feature_key FROM feature_settings LIMIT 0;');
      this.ready = true;
      return true;
    } catch (error) {
      if (error instanceof ydbSdk.YdbError &&
          Reflect.get(error.constructor, 'status') === ydbSdk.StatusCode.SCHEME_ERROR &&
          /(?:path|table).*feature_settings.*(?:does not exist|not found)|(?:cannot find|unknown) table.*feature_settings/i.test(error.message))
        return false;
      throw error;
    }
  }
  async get(key: FeatureKey) {
    const [rows] = await query(
      'DECLARE $k AS Utf8; SELECT payload FROM feature_settings WHERE feature_key=$k;',
      { $k: T.utf8(key) },
    );
    if (!rows.length) return initialFeatureSettings();
    return FeatureSettingsSchema.parse(JSON.parse(String(rows[0]?.payload)));
  }
  async replace(key: FeatureKey, edit: Parameters<FeatureSettingsStore['replace']>[1]) {
    return atomicQuery(async () => {
      const current = await this.get(key);
      if (current.revision !== edit.expectedRevision) return null;
      const next = nextFeatureSettings(current.revision, FeatureEditSchema.parse(edit));
      await query(
        'DECLARE $k AS Utf8; DECLARE $p AS Utf8; UPSERT INTO feature_settings (feature_key, payload) VALUES ($k, $p);',
        { $k: T.utf8(key), $p: T.utf8(JSON.stringify(next)) },
      );
      return next;
    });
  }
  private async storedRoster(): Promise<TesterRoster | null> {
    const [rows] = await query(
      'DECLARE $k AS Utf8; SELECT payload FROM feature_settings WHERE feature_key=$k;',
      { $k: T.utf8(GLOBAL_TESTERS_KEY) },
    );
    if (!rows.length) return null;
    return z.object({
      revision: z.number().int().nonnegative().safe(),
      configured: z.literal(true),
      accountIds: TesterRosterSchema.shape.accountIds,
    }).strict().parse(JSON.parse(String(rows[0]?.payload)));
  }
  async getTesterRoster(): Promise<TesterRoster> {
    return atomicQuery(async () => {
      const stored = await this.storedRoster();
      if (stored) return stored;
      const ids = new Set<string>();
      let revision = 0;
      for (const key of FeatureKeySchema.options) {
        const settings = await this.get(key);
        revision += settings.revision;
        for (const id of settings.testAccountIds) ids.add(id);
      }
      return { configured: false, revision, accountIds: [...ids] };
    });
  }
  async replaceTesterRoster(edit: Parameters<FeatureSettingsStore['replaceTesterRoster']>[0]) {
    return atomicQuery(async () => {
      const current = await this.getTesterRoster();
      if (current.revision !== edit.expectedRevision) return null;
      const next: TesterRoster = { configured: true, revision: edit.expectedRevision + 1, accountIds: [...edit.accountIds] };
      await query(
        'DECLARE $k AS Utf8; DECLARE $p AS Utf8; UPSERT INTO feature_settings (feature_key, payload) VALUES ($k, $p);',
        { $k: T.utf8(GLOBAL_TESTERS_KEY), $p: T.utf8(JSON.stringify(next)) },
      );
      return next;
    });
  }
  async getEffective(key: FeatureKey): Promise<FeatureSettings> {
    return atomicQuery(async () => {
      const current = await this.get(key);
      const roster = await this.storedRoster();
      return roster ? { ...current, testAccountIds: roster.accountIds, revision: current.revision + roster.revision } : current;
    });
  }
  async getEffectiveMany(keys: FeatureKey[]): Promise<Map<FeatureKey, FeatureSettings>> {
    return atomicQuery(async () => {
      const roster = await this.storedRoster();
      const result = new Map<FeatureKey, FeatureSettings>();
      for (const key of keys) {
        const current = await this.get(key);
        result.set(key, roster ? { ...current, testAccountIds: roster.accountIds, revision: current.revision + roster.revision } : current);
      }
      return result;
    });
  }
}
