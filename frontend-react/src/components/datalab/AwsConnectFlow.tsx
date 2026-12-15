/** Connect an AWS account: 1. create the roles with CloudFormation, 2. paste the outputs, 3. verify. */
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Check, Download, ExternalLink, Loader2 } from 'lucide-react';
import { Modal } from '../Modal';
import { CopyButton } from '../Drawer';
import { errorMessage } from '../../services/api';
import {
  AwsSetup, CloudConnection, NewAwsConnection, VerifyResult, awsSetup, createAwsConnection, downloadAwsTemplate,
  verifyConnection,
} from '../../services/datalab';

const ARN = /^arn:aws(-[a-z]+)*:iam::\d{12}:role\/.+$/;

export const AwsConnectFlow: React.FC<{
  open: boolean;
  regions: string[];
  onClose: () => void;
  onChanged: (c: CloudConnection) => void;
}> = ({ open, regions, onClose, onChanged }) => {
  const { t } = useTranslation();
  const [step, setStep] = useState(0);
  const [setup, setSetup] = useState<AwsSetup | null>(null);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [form, setForm] = useState<NewAwsConnection>({ name: '', account_id: '', region: regions[0] || 'eu-west-3', read_role_arn: '', deploy_role_arn: '' });
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState<CloudConnection | null>(null);
  const [result, setResult] = useState<VerifyResult | null>(null);

  useEffect(() => {
    if (!open) return;
    setStep(0); setSaved(null); setResult(null); setFormError(null); setSetupError(null);
    setForm({ name: '', account_id: '', region: regions[0] || 'eu-west-3', read_role_arn: '', deploy_role_arn: '' });
    awsSetup().then(setSetup).catch(async (e) => setSetupError(await errorMessage(e)));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k: keyof NewAwsConnection) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value.trim() === '' ? '' : k === 'name' ? e.target.value : e.target.value.trim() }));

  // Pasting a role ARN fills the account id when it is still empty.
  useEffect(() => {
    const m = form.read_role_arn.match(/^arn:aws(?:-[a-z]+)*:iam::(\d{12}):role\//);
    if (m && !form.account_id) setForm((f) => ({ ...f, account_id: m[1] }));
  }, [form.read_role_arn, form.account_id]);

  const valid = form.name.trim() && /^\d{12}$/.test(form.account_id) && ARN.test(form.read_role_arn) && ARN.test(form.deploy_role_arn);

  const verify = async (conn: CloudConnection) => {
    setStep(2); setResult(null); setBusy(true);
    try {
      const r = await verifyConnection(conn.id);
      setResult(r);
      onChanged(r.connection);
    } catch (e) {
      setResult({ ok: false, connection: conn, buckets: null, databases: null, error: await errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setBusy(true); setFormError(null);
    try {
      const conn = await createAwsConnection({ ...form, name: form.name.trim() });
      setSaved(conn);
      onChanged(conn);
      setBusy(false);
      await verify(conn);
    } catch (e) {
      setFormError(await errorMessage(e));
      setBusy(false);
    }
  };

  const steps = [t('lab.aws.step1'), t('lab.aws.step2'), t('lab.aws.step3')];

  return (
    <Modal isOpen={open} onClose={onClose} title={t('lab.aws.title')} size="lg">
      <ol className="mb-5 flex items-center gap-2 text-xs">
        {steps.map((label, i) => (
          <li key={label} className="flex items-center gap-2">
            <span className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-semibold ${
              i < step ? 'bg-emerald-600 text-white' : i === step ? 'bg-ink text-white' : 'bg-zinc-100 text-ink-muted'}`}>
              {i < step ? <Check className="h-3 w-3" strokeWidth={3} /> : i + 1}
            </span>
            <span className={i === step ? 'font-medium text-ink' : 'text-ink-muted'}>{label}</span>
            {i < steps.length - 1 && <span className="mx-1 h-px w-6 bg-zinc-200" />}
          </li>
        ))}
      </ol>

      {step === 0 && (
        <div className="space-y-4">
          <p className="text-sm text-ink-soft">{t('lab.aws.rolesIntro')}</p>
          <ul className="space-y-1.5 text-sm text-ink-soft">
            <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />{t('lab.aws.readRole')}</li>
            <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />{t('lab.aws.deployRole')}</li>
          </ul>
          {setupError && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{setupError}</p>}
          {!setup && !setupError && <div className="skeleton h-24 rounded-lg" />}
          {setup && (
            <>
              <div className="rounded-lg border border-zinc-200 p-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs text-ink-muted">{t('lab.aws.externalId')}</div>
                    <code className="block truncate text-sm text-ink">{setup.external_id}</code>
                  </div>
                  <CopyButton text={setup.external_id} label={t('lab.copy')} />
                </div>
                {setup.platform_account_id && (
                  <div className="mt-3 flex items-center justify-between gap-3 border-t border-zinc-100 pt-3">
                    <div>
                      <div className="text-xs text-ink-muted">{t('lab.aws.platformAccount')}</div>
                      <code className="text-sm text-ink">{setup.platform_account_id}</code>
                    </div>
                    <CopyButton text={setup.platform_account_id} label={t('lab.copy')} />
                  </div>
                )}
              </div>
              {!setup.configured ? (
                <p className="flex gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {t('lab.aws.notConfigured')}
                </p>
              ) : (
                <>
                  {!setup.quick_create_url && <p className="text-sm text-ink-muted">{t('lab.aws.noQuickCreate')}</p>}
                  <div className="flex flex-wrap gap-2">
                    {setup.quick_create_url && (
                      <a className="btn btn-primary" href={setup.quick_create_url} target="_blank" rel="noopener noreferrer">
                        <ExternalLink className="h-4 w-4" /> {t('lab.aws.launch')}
                      </a>
                    )}
                    <button className="btn btn-secondary" onClick={() => downloadAwsTemplate().catch(async (e) => setSetupError(await errorMessage(e)))}>
                      <Download className="h-4 w-4" /> {t('lab.aws.download')}
                    </button>
                  </div>
                </>
              )}
              <div className="flex justify-end border-t border-zinc-100 pt-4">
                <button className="btn btn-primary" disabled={!setup.configured} onClick={() => setStep(1)}>{t('lab.aws.stackDone')}</button>
              </div>
            </>
          )}
        </div>
      )}

      {step === 1 && (
        <div className="space-y-3">
          <p className="text-sm text-ink-muted">{t('lab.aws.outputsHint')}</p>
          <Field label={t('lab.aws.name')}>
            <input className="input" value={form.name} onChange={set('name')} placeholder={t('lab.aws.namePlaceholder')} maxLength={120} autoFocus />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('lab.aws.accountId')}>
              <input className="input font-mono" value={form.account_id} onChange={set('account_id')} placeholder="123456789012" inputMode="numeric" maxLength={12} />
            </Field>
            <Field label={t('lab.aws.region')}>
              <select className="input" value={form.region} onChange={set('region')}>
                {regions.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </Field>
          </div>
          <Field label={t('lab.aws.readArn')}>
            <input className="input font-mono text-xs" value={form.read_role_arn} onChange={set('read_role_arn')} placeholder="arn:aws:iam::123456789012:role/AgentBIRead" />
          </Field>
          <Field label={t('lab.aws.deployArn')}>
            <input className="input font-mono text-xs" value={form.deploy_role_arn} onChange={set('deploy_role_arn')} placeholder="arn:aws:iam::123456789012:role/AgentBIDeploy" />
          </Field>
          {formError && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>}
          <div className="flex justify-between border-t border-zinc-100 pt-4">
            <button className="btn btn-ghost" onClick={() => setStep(0)}>{t('lab.aws.back')}</button>
            <button className="btn btn-primary" disabled={!valid || busy} onClick={save}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />} {busy ? t('lab.aws.saving') : t('lab.aws.save')}
            </button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4">
          {busy || !result ? (
            <p className="flex items-center gap-2 text-sm text-ink-soft"><Loader2 className="h-4 w-4 animate-spin" /> {t('lab.aws.checking')}</p>
          ) : result.ok ? (
            <p className="flex gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
              <Check className="mt-0.5 h-4 w-4 shrink-0" />
              {t('lab.aws.ok', { buckets: result.buckets ?? 0, databases: result.databases ?? 0 })}
            </p>
          ) : (
            <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              <p className="font-medium">{t('lab.aws.failed')}</p>
              <p className="mt-0.5">{result.error}</p>
              <p className="mt-2 text-red-600/80">{t('lab.aws.savedNotVerified')}</p>
            </div>
          )}
          <div className="flex justify-end gap-2 border-t border-zinc-100 pt-4">
            {result && !result.ok && saved && (
              <button className="btn btn-secondary" disabled={busy} onClick={() => verify(saved)}>{t('lab.aws.retry')}</button>
            )}
            <button className="btn btn-primary" disabled={busy} onClick={onClose}>{t('lab.aws.done')}</button>
          </div>
        </div>
      )}
    </Modal>
  );
};

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="block">
    <span className="mb-1 block text-xs font-medium text-ink-soft">{label}</span>
    {children}
  </label>
);
