/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

declare module '*.css';

/** App version, injected from package.json at build time (see vite.config.ts `define`). */
declare const __APP_VERSION__: string;
declare const __AI_CALL_LOCAL_PILOT__: boolean;
declare const __APP_BUILD__: string;
declare const __SEO_PAGES__: Record<string, { title: string; desc: string; index: boolean; url: string; image: string; ldjson?: Record<string, unknown> }>;

/** Build-time env (from a gitignored `.env`, or the host's build settings). Never committed. */
interface ImportMetaEnv {
  readonly VITE_WEB3FORMS_ACCESS_KEY?: string;
  readonly VITE_FEEDBACK_ENDPOINT?: string;
  readonly VITE_FEEDBACK_EMAIL?: string;
  /** Yandex Metrica counter id (public; enables analytics when set). */
  readonly VITE_YANDEX_METRICA_ID?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
