import * as React from 'react';
import styles from './ui.module.scss';

type Tone = 'info' | 'error';
interface IToast { id: number; message: string; tone: Tone; }
interface IToastApi { show: (message: string, tone?: Tone) => void; }

const ToastContext = React.createContext<IToastApi>({ show: () => undefined });
export function useToast(): IToastApi { return React.useContext(ToastContext); }

/** Polite live region; messages disappear by themselves (errors stay longer) and can be closed. */
export const ToastProvider: React.FC = ({ children }) => {
  const [toasts, setToasts] = React.useState<IToast[]>([]);
  const counter = React.useRef(0);

  const dismiss = React.useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const show = React.useCallback((message: string, tone: Tone = 'info') => {
    counter.current += 1;
    const id = counter.current;
    setToasts((t) => t.concat([{ id, message, tone }]));
    window.setTimeout(() => dismiss(id), tone === 'error' ? 9000 : 5000);
  }, [dismiss]);
  const api = React.useMemo(() => ({ show }), [show]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className={styles.toasts} aria-live="polite" aria-atomic="false">
        {toasts.map((t) => (
          <div key={t.id} className={t.tone === 'error' ? styles.toast + ' ' + styles.toastError : styles.toast} role={t.tone === 'error' ? 'alert' : 'status'}>
            <span>{t.message}</span>
            <button type="button" className={styles.toastClose} onClick={() => dismiss(t.id)} aria-label="Dismiss message">x</button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
};
