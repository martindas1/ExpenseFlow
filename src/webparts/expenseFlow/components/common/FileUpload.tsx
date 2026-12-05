import * as React from 'react';
import styles from './ui.module.scss';
import { Button } from './Primitives';
import { validateReceiptFile } from '../../utils/files';

const ACCEPT = 'image/jpeg,image/png,application/pdf,.jpg,.jpeg,.png,.pdf';

export interface IFileUploadProps {
  id: string;
  label: string;
  file: File | undefined;
  onChange: (file: File | undefined) => void;
  /** From the ReceiptMaxMB setting. */
  maxMB: number;
  error?: string;
}

export const FileUpload: React.FC<IFileUploadProps> = ({ id, label, file, onChange, maxMB, error }) => {
  const [dragging, setDragging] = React.useState(false);
  const [localError, setLocalError] = React.useState<string | undefined>(undefined);
  const [previewUrl, setPreviewUrl] = React.useState<string | undefined>(undefined);
  const inputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (file && file.type.indexOf('image/') === 0) {
      const url = URL.createObjectURL(file);
      setPreviewUrl(url);
      return () => URL.revokeObjectURL(url);
    }
    setPreviewUrl(undefined);
    return undefined;
  }, [file]);

  const accept = (f: File | undefined): void => {
    if (!f) { return; }
    const problem = validateReceiptFile(f.name, f.type, f.size, maxMB);
    setLocalError(problem);
    if (!problem) { onChange(f); }
  };
  const shownError = localError || error;

  return (
    <div className={styles.field}>
      <span className={styles.label} id={id + '-label'}>{label}</span>
      {file ? (
        <div className={styles.preview}>
          {previewUrl ? <img className={styles.thumb} src={previewUrl} alt="Receipt preview" /> : <span className={styles.thumb} aria-hidden="true">PDF</span>}
          <span className={styles.previewInfo}>{file.name}<br /><span className={styles.hint}>{(file.size / 1024).toFixed(0)} KB</span></span>
          <Button small onClick={() => { setLocalError(undefined); onChange(undefined); }} ariaLabel={'Remove ' + file.name}>Remove</Button>
        </div>
      ) : (
        <div
          className={dragging ? styles.drop + ' ' + styles.dropActive : styles.drop}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); accept(e.dataTransfer.files[0]); }}
          onClick={() => { if (inputRef.current) { inputRef.current.click(); } }}
        >
          <input
            ref={inputRef} id={id} type="file" className={styles.fileInput} accept={ACCEPT}
            aria-labelledby={id + '-label'} aria-describedby={id + '-hint'}
            onChange={(e) => accept(e.target.files ? e.target.files[0] : undefined)}
          />
          Drag a receipt here or <strong>browse</strong>
        </div>
      )}
      <span id={id + '-hint'} className={styles.hint}>JPG, PNG or PDF, up to {maxMB} MB.</span>
      {shownError && <span className={styles.error} role="alert">{shownError}</span>}
    </div>
  );
};
