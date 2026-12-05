import * as React from 'react';
import { Dialog as FluentDialog, DialogType } from '@fluentui/react/lib/Dialog';

/**
 * Dialogs and panels render into the app's <LayerHost> (z-index 1000000), so they always cover
 * the fixed app header. The host id travels through this context.
 */
export const LAYER_HOST_ID = 'expenseFlowLayerHost';
export const LayerHostContext = React.createContext<string>(LAYER_HOST_ID);
export function useLayerHostId(): string { return React.useContext(LayerHostContext); }

export interface IDialogProps {
  open: boolean;
  title: string;
  subText?: string;
  onDismiss: () => void;
  /** Buttons for the footer (use the shared Button). */
  footer?: React.ReactNode;
}

export const Dialog: React.FC<IDialogProps> = ({ open, title, subText, onDismiss, footer, children }) => {
  const hostId = useLayerHostId();
  return (
    <FluentDialog
      hidden={!open}
      onDismiss={onDismiss}
      dialogContentProps={{ type: DialogType.normal, title, subText }}
      modalProps={{ layerProps: { hostId }, isBlocking: true }}
    >
      {children}
      {footer && <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>{footer}</div>}
    </FluentDialog>
  );
};
