import * as React from 'react';
import * as ReactDom from 'react-dom';
import { LayerHost } from '@fluentui/react/lib/Layer';
import styles from './shell/shell.module.scss';
import type { IExpenseFlowProps } from './IExpenseFlowProps';
import { injectCanvasStyles, removeCanvasStyles, measureHeaderOffset } from './common/fullBleed';
import { LAYER_HOST_ID, LayerHostContext, ToastProvider } from './common';
import { ServicesContext, RoleProvider } from '../context/AppContext';
import { ExpenseDataProvider } from '../context/ExpenseDataContext';
import { NavProvider } from '../context/NavContext';
import { AppHeader } from './shell/AppHeader';
import { AppRouter } from './shell/AppRouter';
import { Sidebar } from './shell/Sidebar';
import { DeepLinkHost } from '../views/details/DeepLinkDialog';

export const HEADER_HEIGHT = 88;

const MAIN_ID = 'expenseFlowMain';

const ExpenseFlowShell: React.FC<IExpenseFlowProps> = (props) => {
  const { domElement, onEditPage, isSiteOwner, isEditMode, companyName } = props;

  const [editBarOpen, setEditBarOpen] = React.useState(false);
  const [headerOffset, setHeaderOffset] = React.useState(HEADER_HEIGHT);
  const mainRef = React.useRef<HTMLElement>(null);

  // Remove SharePoint's canvas width limits while the web part is on the page (not in edit mode).
  React.useEffect(() => {
    if (isEditMode) { return undefined; }
    injectCanvasStyles();
    return () => removeCanvasStyles();
  }, [isEditMode]);

  // Command bar closed: the app starts right under its own header. Open: start below whatever SharePoint chrome is on screen.
  React.useEffect(() => {
    if (!editBarOpen) { setHeaderOffset(HEADER_HEIGHT); return undefined; }
    const measure = (): void => setHeaderOffset(Math.max(HEADER_HEIGHT, measureHeaderOffset(domElement)));
    const early = window.setTimeout(measure, 100);
    const late = window.setTimeout(measure, 500);
    window.addEventListener('resize', measure);
    return () => { window.clearTimeout(early); window.clearTimeout(late); window.removeEventListener('resize', measure); };
  }, [editBarOpen, domElement]);

  const toggleEdit = (): void => setEditBarOpen(onEditPage());

  // Dialogs and panels render into this host, above the fixed header.
  const layerHost = ReactDom.createPortal(
    <LayerHost id={LAYER_HOST_ID} style={{ position: 'fixed', top: 0, left: 0, zIndex: 1000000 }} />,
    document.body
  );

  // In SharePoint's edit mode a fixed full-screen shell would cover the page editor,
  // so render in normal flow with a notice instead.
  if (isEditMode) {
    return (
      <div className={styles.scope}>
        <p className={styles.editNotice}>
          ExpenseFlow is in page edit mode. The full-screen layout is switched off here and returns when you save or republish the page.
        </p>
        <div className={styles.flowFrame}>
          <AppHeader height={88} inFlow isSiteOwner={false} editBarOpen={false} onEditPage={toggleEdit} />
          <div className={styles.flowBody}>
            <Sidebar companyName={companyName} />
            <main className={styles.content}><AppRouter /></main>
          </div>
        </div>
        {layerHost}
      </div>
    );
  }

  const skipToContent = (e: React.MouseEvent<HTMLAnchorElement>): void => {
    e.preventDefault();
    if (mainRef.current) { mainRef.current.focus(); }
  };

  return (
    <>
      {ReactDom.createPortal(
        <div className={styles.scope}>
          <a href={'#' + MAIN_ID} className={styles.skipLink} onClick={skipToContent}>Skip to content</a>
          <AppHeader height={HEADER_HEIGHT} isSiteOwner={isSiteOwner} editBarOpen={editBarOpen} onEditPage={toggleEdit} />
        </div>,
        document.body
      )}
      {layerHost}
      <div className={styles.shell} style={{ top: headerOffset, height: 'calc(100vh - ' + headerOffset + 'px)' }}>
        <Sidebar companyName={companyName} />
        <main id={MAIN_ID} ref={mainRef} tabIndex={-1} className={styles.content}>
          <AppRouter />
        </main>
      </div>
    </>
  );
};

const ExpenseFlow: React.FC<IExpenseFlowProps> = (props) => (
  <ServicesContext.Provider value={props.services}>
    <RoleProvider isSiteOwner={props.isSiteOwner}>
      <ExpenseDataProvider>
        <NavProvider>
          <LayerHostContext.Provider value={LAYER_HOST_ID}>
            <ToastProvider>
              <ExpenseFlowShell {...props} />
              <DeepLinkHost expenseId={props.deepLinkExpenseId} onClosed={props.onDeepLinkClosed} />
            </ToastProvider>
          </LayerHostContext.Provider>
        </NavProvider>
      </ExpenseDataProvider>
    </RoleProvider>
  </ServicesContext.Provider>
);

export default ExpenseFlow;
