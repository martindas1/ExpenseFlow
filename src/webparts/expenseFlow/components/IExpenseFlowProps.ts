import type { IServices } from '../services';

export interface IExpenseFlowProps {
  description: string;
  isDarkTheme: boolean;
  environmentMessage: string;
  userDisplayName: string;
  domElement: HTMLElement;
  /** Toggles SharePoint's native command bar; returns whether it is now visible. */
  onEditPage: () => boolean;
  /** True when the current user can manage the site (ManageWeb) or is a site admin. */
  isSiteOwner: boolean;
  /** True when the page is in SharePoint's edit mode. */
  isEditMode: boolean;
  services: IServices;
  /** Shown at the top of the sidebar (web part property). */
  companyName: string;
  /** Value of a deep link (?ExpenseID=EXP-2026-0018 or an id); opens as a popup once the app is ready. */
  deepLink?: string;
  /** Called when the popup is closed, so the host can drop the id from the address bar. */
  onDeepLinkClosed?: () => void;
}
