import * as React from 'react';
import { Tabs } from '../components/common';
import { useRole } from '../context/AppContext';
import { EntityKey, entityDef } from '../core/adminEntities';
import { AiTab } from './settings/AiTab';
import { AutomationsTab } from './settings/AutomationsTab';
import { EntityEditor } from './settings/EntityEditor';
import { NotificationsTab } from './settings/NotificationsTab';
import { RolesTab } from './settings/RolesTab';
import settingsStyles from './settings/settings.module.scss';
import styles from './views.module.scss';

const EDITORS: ReadonlyArray<EntityKey> = ['routing', 'policy', 'categories', 'costCenters', 'settings'];

/**
 * Everyone gets "My notifications". The administrator tabs each need their own manage_* permission, which is
 * checked here AND again in the service for every read and write.
 */
const SettingsView: React.FC = () => {
  const { can, reload } = useRole();
  const tabs = [{ key: 'notifications', label: 'Notifications' }]
    .concat(can('manage_automations', 'config') ? [{ key: 'automations', label: 'Automations' }] : [])
    .concat(EDITORS.filter((k) => can(entityDef(k).action, 'config')).map((k) => ({ key: k, label: entityDef(k).title })))
    .concat(can('manage_roles', 'config') ? [{ key: 'roles', label: 'Roles' }] : [])
    .concat(can('manage_settings', 'config') ? [{ key: 'ai', label: 'AI' }] : []);
  const [tab, setTab] = React.useState('notifications');
  const current = tabs.some((t) => t.key === tab) ? tab : 'notifications';

  let panel: React.ReactNode;
  if (current === 'notifications') { panel = <NotificationsTab />; }
  else if (current === 'automations') { panel = <AutomationsTab />; }
  else if (current === 'roles') { panel = <RolesTab />; }
  else if (current === 'ai') { panel = <AiTab />; }
  else { panel = <EntityEditor key={current} entity={current as EntityKey} onSaved={current === 'settings' ? reload : undefined} />; }

  return (
    <div className={styles.page}>
      <div className={styles.pageHeader}><h1 className={styles.pageTitle}>Settings</h1></div>
      <div className={settingsStyles.tabsScroll}><Tabs tabs={tabs} selected={current} onChange={setTab} label="Settings sections" /></div>
      <div role="tabpanel" aria-labelledby={'tab-' + current} className={settingsStyles.panel}>{panel}</div>
    </div>
  );
};

export default SettingsView;
