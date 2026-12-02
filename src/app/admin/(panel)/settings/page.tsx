import { loadSettings, maskKey } from '@/lib/settings';
import { SettingsForm, PasswordForm } from './Forms';
import { requireAdminPage } from '@/lib/auth';

export default async function SettingsPage() {
  const admin = await requireAdminPage();
  const { apiKey, ...s } = await loadSettings();
  return (
    <>
      <header><h1>Settings</h1><p className="muted">OpenRouter key, generation options and your admin account.</p></header>
      <div className="grid g2" style={{ alignItems: 'start' }}>
        <SettingsForm initial={{ ...s, hasApiKey: !!apiKey, apiKeyMasked: maskKey(apiKey) }} />
        <PasswordForm email={admin.email} />
      </div>
    </>
  );
}
