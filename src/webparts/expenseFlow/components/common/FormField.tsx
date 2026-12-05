import * as React from 'react';
import styles from './ui.module.scss';

export interface IFieldAria { id: string; 'aria-invalid': boolean; 'aria-describedby': string | undefined; 'aria-required': boolean; }

export interface IFormFieldProps {
  id: string;
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  children: (aria: IFieldAria, inputClassName: string) => React.ReactNode;
}

/** Label + control + hint + error, with the ids wired up for screen readers. */
export const FormField: React.FC<IFormFieldProps> = ({ id, label, required, hint, error, children }) => {
  const describedBy = [hint ? id + '-hint' : '', error ? id + '-error' : ''].filter((x) => x).join(' ') || undefined;
  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {label}{required && <span className={styles.required} aria-hidden="true">*</span>}
        {required && <span className={styles.srOnly}> (required)</span>}
      </label>
      {children({ id, 'aria-invalid': !!error, 'aria-describedby': describedBy, 'aria-required': !!required }, styles.input)}
      {hint && <span id={id + '-hint'} className={styles.hint}>{hint}</span>}
      {error && <span id={id + '-error'} className={styles.error} role="alert">{error}</span>}
    </div>
  );
};
