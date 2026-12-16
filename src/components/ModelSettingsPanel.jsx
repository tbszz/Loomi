import React, { useEffect, useState } from 'react';
import { ExternalLink, KeyRound, RefreshCw, Sparkles, X } from 'lucide-react';
import { useI18n } from '../i18nContext.js';
import { usePresence } from '../motionHooks.jsx';
import './modelSettings.css';

// Anthropic-compatible endpoints that can run the chat Agent. Picking one only
// fills the form; the user still supplies their own key.
const PROVIDER_PRESETS = [
  { id: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/anthropic', model: 'deepseek-chat' },
  { id: 'bigmodel', labelKey: 'settings.zhipu', baseUrl: 'https://open.bigmodel.cn/api/anthropic', model: 'glm-5.3' }
];

// Subscriptions the user signs in to inside Magpie (yetone/magpie), matched
// by the provider ids its plugins register.
const MAGPIE_SUBSCRIPTIONS = [
  { id: 'codex', label: 'Codex', providers: ['codex', 'chatgpt', 'openai-codex'] },
  { id: 'antigravity', label: 'Antigravity', providers: ['agy-cli', 'antigravity'] },
  { id: 'workbuddy', label: 'WorkBuddy', providers: ['workbuddy', 'workbuddy-ai', 'codebuddy'] },
  { id: 'doubao', labelKey: 'settings.doubao', providers: ['doubao-work', 'magpie-doubao', 'doubao'] }
];

const providerOf = model => model.provider || model.id.split('/')[0];

const sameUrl = (a, b) => String(a || '').trim().replace(/\/+$/, '') === b;

export function ModelSettingsPanel({ visible, settings, onClose, onSubmit, onRefresh }) {
  const { t } = useI18n();
  const { mounted, closing } = usePresence(visible);
  const [mode, setMode] = useState('default');
  const [protocol, setProtocol] = useState('anthropic');
  const [baseUrl, setBaseUrl] = useState('');
  const [model, setModel] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [magpieModel, setMagpieModel] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setMode(settings.mode || 'default');
    setProtocol(settings.protocol || 'anthropic');
    setBaseUrl(settings.baseUrl || '');
    setModel(settings.mode === 'custom' ? settings.model || '' : '');
    setMagpieModel(settings.mode === 'custom' ? '' : settings.model || '');
    setError('');
    setSaving(false);
    // Form values come from the settings at open time; a status refresh while
    // the dialog is open must not overwrite what the user is editing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // Magpie may have been started, or a subscription signed in, since load.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (visible) onRefresh?.(); }, [visible]);

  useEffect(() => {
    if (!visible) return undefined;
    const onKey = event => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible, onClose]);

  if (!mounted) return null;
  const defaultUnavailable = settings.defaultAvailable === false;
  const magpie = settings.defaultSource === 'env' ? null : settings.magpie;
  const canOpenMagpie = typeof window !== 'undefined' && typeof window.resumeDesktop?.openMagpie === 'function';

  async function refresh() {
    if (refreshing || !onRefresh) return;
    setRefreshing(true);
    await onRefresh();
    setRefreshing(false);
  }

  const magpieTools = (
    <div className="magpie-tools">
      {canOpenMagpie ? <button type="button" onClick={() => window.resumeDesktop.openMagpie()}><ExternalLink size={14} aria-hidden="true" />{t('settings.openMagpie')}</button> : null}
      <button type="button" onClick={refresh} disabled={refreshing} data-busy={refreshing || undefined}><RefreshCw size={14} aria-hidden="true" />{t('settings.refresh')}</button>
    </div>
  );

  function magpieSection() {
    if (!magpie.running) {
      return (
        <div className="magpie-panel" data-tone="warning">
          <p>{t('settings.magpieOffline')}</p>
          {magpieTools}
        </div>
      );
    }
    const models = magpie.models || [];
    const groups = [...new Set(models.map(providerOf))];
    const selected = models.some(item => item.id === magpieModel) ? magpieModel : '';
    return (
      <div className="magpie-panel">
        <div className="magpie-head">
          <span className="magpie-dot" aria-hidden="true" />
          <strong>{t('settings.magpieConnected')}</strong>
          {magpieTools}
        </div>
        <ul className="magpie-subs">
          {MAGPIE_SUBSCRIPTIONS.map(sub => {
            const quota = (magpie.quotas || []).find(item => sub.providers.includes(item.provider));
            const signedIn = Boolean(quota) || models.some(item => sub.providers.includes(providerOf(item)));
            return (
              <li key={sub.id} data-on={signedIn || undefined}>
                <span>{sub.label || t(sub.labelKey)}</span>
                <em>{!signedIn ? t('settings.notSignedIn') : Number.isFinite(quota?.remaining) ? t('settings.remaining', { percent: Math.round(quota.remaining) }) : t('settings.signedIn')}</em>
              </li>
            );
          })}
        </ul>
        <span className="model-field-label">{t('settings.magpieModel')}</span>
        <input type="hidden" name="magpieModel" value={selected} />
        <div className="magpie-models" role="radiogroup" aria-label={t('settings.magpieModel')}>
          <button type="button" role="radio" aria-checked={!selected} onClick={() => setMagpieModel('')}>{t('settings.magpieAuto')}</button>
          {groups.map(group => (
            <div className="magpie-group" key={group}>
              <span>{group}</span>
              {models.filter(item => providerOf(item) === group).map(item => (
                <button type="button" role="radio" key={item.id} aria-checked={selected === item.id} onClick={() => setMagpieModel(item.id)}>{item.id.startsWith(`${group}/`) ? item.id.slice(group.length + 1) : item.name || item.id}</button>
              ))}
            </div>
          ))}
        </div>
        <small className="model-field-hint" data-tone="warning">{t('settings.magpieRisk')}</small>
      </div>
    );
  }
  const activePreset = PROVIDER_PRESETS.find(preset => sameUrl(baseUrl, preset.baseUrl))?.id || 'other';

  function applyPreset(preset) {
    setProtocol('anthropic');
    setBaseUrl(preset?.baseUrl || '');
    setModel(preset?.model || '');
  }

  async function submit(event) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    const failure = await onSubmit(event);
    setSaving(false);
    if (failure) setError(failure);
  }

  const modeOption = (value, Icon, title, hint, badge) => (
    <button type="button" role="radio" aria-checked={mode === value} className="model-mode" data-active={mode === value} onClick={() => { setMode(value); setError(''); }}>
      <Icon size={17} strokeWidth={1.8} aria-hidden="true" />
      <span className="model-mode-text"><strong>{title}</strong><span>{hint}</span></span>
      {badge ? <em>{badge}</em> : null}
    </button>
  );

  return (
    <div
      className="settings-layer"
      data-closing={closing}
      inert={closing || undefined}
      aria-hidden={closing || undefined}
      role="dialog"
      aria-modal="true"
      aria-label={t('workspace.modelSettings')}
      onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}
    >
      <form className="settings-panel model-settings" onSubmit={submit}>
        <header className="model-settings-head">
          <div>
            <h2>{t('workspace.modelSettings')}</h2>
            <p>{t('settings.subtitle')}</p>
          </div>
          <button type="button" className="model-settings-close" onClick={onClose} aria-label={t('workspace.closeSettings')}><X size={17} /></button>
        </header>

        <input type="hidden" name="mode" value={mode} />
        <input type="hidden" name="protocol" value={protocol} />
        <div className="model-modes" role="radiogroup" aria-label={t('workspace.mode')}>
          {modeOption('default', Sparkles, t('workspace.default'), t('settings.defaultHint'), defaultUnavailable ? t('settings.unavailable') : '')}
          {modeOption('custom', KeyRound, t('workspace.custom'), t('settings.customHint'))}
        </div>

        {mode === 'default' && magpie ? magpieSection() : mode === 'default' ? (
          <p className="model-settings-note" data-tone={defaultUnavailable ? 'warning' : undefined}>
            {defaultUnavailable ? t('settings.defaultUnavailableNote') : t('workspace.useTheSystemModelNoSetupRequired')}
          </p>
        ) : (
          <div className="model-fields">
            <div className="model-field">
              <span className="model-field-label">{t('settings.provider')}</span>
              <div className="model-chips">
                {PROVIDER_PRESETS.map(preset => (
                  <button type="button" key={preset.id} aria-pressed={activePreset === preset.id} onClick={() => applyPreset(preset)}>{preset.label || t(preset.labelKey)}</button>
                ))}
                <button type="button" aria-pressed={activePreset === 'other'} onClick={() => activePreset !== 'other' && applyPreset(null)}>{t('settings.other')}</button>
              </div>
            </div>

            <div className="model-field">
              <span className="model-field-label">{t('workspace.protocol')}</span>
              <div className="model-segmented" role="radiogroup" aria-label={t('workspace.protocol')}>
                {[['anthropic', t('settings.anthropicShort')], ['openai', t('settings.openaiShort')]].map(([value, label]) => (
                  <button type="button" role="radio" key={value} aria-checked={protocol === value} onClick={() => setProtocol(value)}>{label}</button>
                ))}
              </div>
              <small className="model-field-hint" data-tone={protocol === 'openai' ? 'warning' : undefined}>{protocol === 'openai' ? t('settings.openaiHint') : t('settings.anthropicHint')}</small>
            </div>

            <label className="model-field">
              <span className="model-field-label">{t('settings.baseUrl')}</span>
              <input name="baseUrl" value={baseUrl} onChange={event => setBaseUrl(event.target.value)} placeholder="https://api.deepseek.com/anthropic" spellCheck="false" autoComplete="off" required />
            </label>
            <label className="model-field">
              <span className="model-field-label">{t('settings.model')}</span>
              <input name="model" value={model} onChange={event => setModel(event.target.value)} placeholder="deepseek-chat" spellCheck="false" autoComplete="off" required />
              <small className="model-field-hint">{t('settings.modelHint')}</small>
            </label>
            <label className="model-field">
              <span className="model-field-label">{t('settings.apiKey')}</span>
              <input name="apiKey" type="password" placeholder={settings.hasApiKey ? '••••••••••••' : 'sk-…'} autoComplete="off" required={!settings.hasApiKey} />
              {settings.hasApiKey ? <small className="model-field-hint">{t('settings.keySaved')}</small> : null}
            </label>
          </div>
        )}

        {error ? <p className="model-settings-error" role="alert">{error}</p> : null}

        <footer className="model-settings-actions">
          <button type="button" className="model-settings-cancel" onClick={onClose}>{t('settings.cancel')}</button>
          <button type="submit" disabled={saving}>{saving ? t('settings.saving') : t('workspace.saveSettings')}</button>
        </footer>
      </form>
    </div>
  );
}
