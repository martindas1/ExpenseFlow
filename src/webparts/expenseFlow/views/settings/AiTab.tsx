import * as React from 'react';
import { Card, Notice } from '../../components/common';
import { useRole } from '../../context/AppContext';
import { ADVISORY_ACTIONS, FORBIDDEN_AI_ACTIONS, NoopAiProvider } from '../../core/aiGuard';
import styles from './settings.module.scss';

/** Read-only AI status and guardrails. AI is an optional advisor, off by default, with no code path to decide or pay. */
export const AiTab: React.FC = () => {
  const { settings } = useRole();
  const provider = new NoopAiProvider();
  return (
    <Card title="AI advisor">
      <p>
        Status: <span className={styles.tag + (settings.aiEnabled ? ' ' + styles.tagOn : '')}>{settings.aiEnabled ? 'On' : 'Off'}</span>{' '}
        Provider: <span className={styles.tag}>{provider.name === 'none' ? 'None installed' : provider.name}</span>
      </p>
      <Notice>
        This web part ships with no AI provider, so nothing produces suggestions even when AIEnabled is true. No API keys or model endpoints are stored in the web part.
        Change AIEnabled under App settings (default false).
      </Notice>
      <h3>What AI may do (advice only, labelled &quot;AI suggestion&quot;, accepted or dismissed by a person)</h3>
      <div className={styles.chips}>{ADVISORY_ACTIONS.map((a) => <span key={a} className={styles.tag}>{a.replace(/_/g, ' ')}</span>)}</div>
      <h3>What AI can never do (no code path exists)</h3>
      <div className={styles.chips}>{FORBIDDEN_AI_ACTIONS.map((a) => <span key={a} className={styles.tag}>{a.replace(/_/g, ' ')}</span>)}</div>
      {settings.aiBlockedActions.length > 0 && <p className={styles.muted}>Also switched off by AIBlockedActions: {settings.aiBlockedActions.join(', ')}.</p>}
    </Card>
  );
};
