import * as React from 'react';
import { ILifecycleStep, StepState } from '../../utils/lifecycle';
import styles from './details.module.scss';
import ui from '../../components/common/ui.module.scss';

const SR_TEXT: { [k in StepState]: string } = { done: 'Completed', current: 'Current step', todo: 'Not reached yet', stopped: 'Stopped' };

/** Tick = done, filled dot = current, empty ring = to do, cross = stopped. Text always accompanies the shape. */
const Marker: React.FC<{ state: StepState }> = ({ state }) => (
  <span className={styles.marker} aria-hidden="true">
    <svg width="18" height="18" viewBox="0 0 18 18" focusable="false">
      {state === 'done' && <path d="M3 9.5l4 4 8-9" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />}
      {state === 'current' && (<g><circle cx="9" cy="9" r="7" fill="none" stroke="currentColor" strokeWidth="1.8" /><circle cx="9" cy="9" r="3.5" fill="currentColor" /></g>)}
      {state === 'todo' && <circle cx="9" cy="9" r="7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeDasharray="2 2.5" />}
      {state === 'stopped' && <path d="M4 4l10 10M14 4L4 14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />}
    </svg>
  </span>
);

export const Lifecycle: React.FC<{ steps: ReadonlyArray<ILifecycleStep> }> = ({ steps }) => (
  <ol className={styles.lifecycle} aria-label="Expense lifecycle">
    {steps.map((s) => {
      const cls = [styles.step, s.state === 'current' ? styles.stepCurrent : '', s.state === 'todo' ? styles.stepTodo : '', s.state === 'stopped' ? styles.stepStopped : ''].filter((x) => x).join(' ');
      return (
        <li key={s.key} className={cls} aria-current={s.state === 'current' ? 'step' : undefined}>
          <span className={styles.stepHead}><Marker state={s.state} />{s.label}</span>
          <span className={styles.stepNote}><span className={ui.srOnly}>{SR_TEXT[s.state]}. </span>{s.note || (s.state === 'done' ? 'Done' : '')}</span>
        </li>
      );
    })}
  </ol>
);
