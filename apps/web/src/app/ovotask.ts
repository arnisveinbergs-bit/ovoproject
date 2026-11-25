import { OvoTaskClient, type OtUser, type OvoTaskConfig } from '@ovoproject/ovotask';

/** Connection settings for the OvoTask integration, kept on this computer only. */
export interface OvoTaskSettings extends OvoTaskConfig {
  orgName: string;
  userName: string;
  /** Last used project per direction, to preselect it next time. */
  lastProjectId?: string | null;
}

const KEY = 'ovoproject.ovotask';
const listeners = new Set<() => void>();
let cached: OvoTaskSettings | null | undefined;

export const readOvoTaskSettings = (): OvoTaskSettings | null => {
  if (cached !== undefined) return cached;
  try {
    const raw = localStorage.getItem(KEY);
    cached = raw ? (JSON.parse(raw) as OvoTaskSettings) : null;
  } catch {
    cached = null;
  }
  return cached;
};

export const writeOvoTaskSettings = (s: OvoTaskSettings | null): void => {
  cached = s;
  try {
    if (s) localStorage.setItem(KEY, JSON.stringify(s));
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode */
  }
  for (const l of listeners) l();
};

export const subscribeOvoTask = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export const normalizeServerUrl = (url: string): string => {
  let u = url.trim();
  if (!u) return '';
  if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
  return u.replace(/\/+$/, '').replace(/\/api\/v1$/, '');
};

export const makeClient = (s: Pick<OvoTaskConfig, 'baseUrl' | 'token' | 'orgId'>): OvoTaskClient =>
  new OvoTaskClient({ baseUrl: s.baseUrl, token: s.token, orgId: s.orgId });

/** Verify a token: who it belongs to and which organisations it can see. */
export const testConnection = async (
  baseUrl: string,
  token: string,
): Promise<{ user: OtUser; orgs: { id: string; name: string }[] }> => {
  const client = new OvoTaskClient({ baseUrl, token, orgId: '-' });
  const [user, orgs] = await Promise.all([client.me(), client.orgs()]);
  return { user, orgs: orgs.map((o) => ({ id: o.id, name: o.name })) };
};
