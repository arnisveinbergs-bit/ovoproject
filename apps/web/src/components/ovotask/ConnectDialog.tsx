import * as Dialog from '@radix-ui/react-dialog';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  normalizeServerUrl,
  readOvoTaskSettings,
  testConnection,
  writeOvoTaskSettings,
} from '@/app/ovotask';
import { Button } from '@/ui/button';

const input = 'h-8 w-full rounded-md border border-border bg-surface px-2 text-sm';

/** Server URL + personal API token; the token is verified and the organisation chosen before saving. */
export const ConnectDialog = ({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) => {
  const { t } = useTranslation('ovotask');
  const saved = readOvoTaskSettings();
  const [server, setServer] = useState(saved?.baseUrl ?? '');
  const [token, setToken] = useState(saved?.token ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    user: { id: string; name: string };
    orgs: { id: string; name: string }[];
  } | null>(null);
  const [orgId, setOrgId] = useState(saved?.orgId ?? '');

  useEffect(() => {
    if (!open) return;
    const s = readOvoTaskSettings();
    setServer(s?.baseUrl ?? '');
    setToken(s?.token ?? '');
    setOrgId(s?.orgId ?? '');
    setResult(null);
    setError(null);
  }, [open]);

  const test = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await testConnection(normalizeServerUrl(server), token.trim());
      setResult(r);
      if (!r.orgs.some((o) => o.id === orgId)) setOrgId(r.orgs[0]?.id ?? '');
    } catch (e) {
      setResult(null);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    const org = result?.orgs.find((o) => o.id === orgId);
    if (!result || !org) return;
    writeOvoTaskSettings({
      baseUrl: normalizeServerUrl(server),
      token: token.trim(),
      orgId: org.id,
      orgName: org.name,
      userName: result.user.name,
      lastProjectId: saved?.lastProjectId ?? null,
    });
    toast.success(
      t('connect.connectedAs', { server: normalizeServerUrl(server), name: result.user.name }),
    );
    onOpenChange(false);
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[520px] max-w-[95vw] -translate-x-1/2 -translate-y-1/2 rounded-lg border bg-surface p-5 shadow-panel">
          <Dialog.Title className="text-base font-semibold">{t('connect.title')}</Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-fg-muted">
            {t('connect.hint')}
          </Dialog.Description>
          <div className="mt-4 flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-fg-muted">{t('connect.server')}</span>
              <input
                className={input}
                value={server}
                onChange={(e) => setServer(e.target.value)}
                placeholder={t('connect.serverPlaceholder')}
                autoComplete="off"
                spellCheck={false}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-fg-muted">{t('connect.token')}</span>
              <input
                className={input}
                type="password"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder={t('connect.tokenPlaceholder')}
                autoComplete="off"
              />
            </label>
            <div className="flex items-center gap-3">
              <Button
                variant="secondary"
                disabled={busy || !server.trim() || !token.trim()}
                onClick={() => void test()}
              >
                {busy ? t('connect.testing') : t('connect.test')}
              </Button>
              {result ? (
                <span className="text-sm text-success">
                  {t('connect.testedAs', { name: result.user.name })}
                </span>
              ) : null}
              {error ? (
                <span className="text-sm text-danger">
                  {t('connect.failed', { message: error })}
                </span>
              ) : null}
            </div>
            {result ? (
              <label className="flex flex-col gap-1 text-sm">
                <span className="text-fg-muted">{t('connect.org')}</span>
                {result.orgs.length ? (
                  <select
                    className={input}
                    value={orgId}
                    onChange={(e) => setOrgId(e.target.value)}
                  >
                    {result.orgs.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="text-danger">{t('connect.noOrgs')}</span>
                )}
              </label>
            ) : null}
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <Dialog.Close asChild>
              <Button variant="outline">{t('common:action.cancel')}</Button>
            </Dialog.Close>
            <Button variant="primary" disabled={!result || !orgId} onClick={save}>
              {t('connect.save')}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
