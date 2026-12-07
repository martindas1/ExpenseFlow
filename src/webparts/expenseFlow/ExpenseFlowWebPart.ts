import * as React from 'react';
import * as ReactDom from 'react-dom';
import { Version, DisplayMode } from '@microsoft/sp-core-library';
import { SPPermission } from '@microsoft/sp-page-context';
import {
  type IPropertyPaneConfiguration,
  PropertyPaneTextField
} from '@microsoft/sp-property-pane';
import { BaseClientSideWebPart } from '@microsoft/sp-webpart-base';
import { IReadonlyTheme } from '@microsoft/sp-component-base';

import * as strings from 'ExpenseFlowWebPartStrings';
import { spfi, SPFx } from '@pnp/sp';
import { createServices, IServices } from './services';
import ExpenseFlow, { HEADER_HEIGHT } from './components/ExpenseFlow';
import { IExpenseFlowProps } from './components/IExpenseFlowProps';
import { clearDeepLink, readDeepLink } from './utils/deepLink';

const DEFAULT_COMPANY = 'Redfern Capital Partners';

export interface IExpenseFlowWebPartProps {
  description: string;
  companyName: string;
}

export default class ExpenseFlowWebPart extends BaseClientSideWebPart<IExpenseFlowWebPartProps> {

  private _isDarkTheme: boolean = false;
  private _environmentMessage: string = '';
  private _isCommandBarVisible: boolean = false;
  private _isSiteOwner: boolean = false;
  private _services!: IServices;

  public render(): void {
    const element: React.ReactElement<IExpenseFlowProps> = React.createElement(
      ExpenseFlow,
      {
        description: this.properties.description,
        isDarkTheme: this._isDarkTheme,
        environmentMessage: this._environmentMessage,
        userDisplayName: this.context.pageContext.user.displayName,
        domElement: this.domElement,
        onEditPage: this._toggleCommandBar,
        isSiteOwner: this._isSiteOwner,
        isEditMode: this.displayMode === DisplayMode.Edit,
        services: this._services,
        companyName: this.properties.companyName || DEFAULT_COMPANY,
        deepLinkExpenseId: readDeepLink(window.location.search),
        onDeepLinkClosed: clearDeepLink
      }
    );

    // Page chrome overrides follow the display mode (switched off while editing).
    this._injectChromeOverride();
    this._applyCommandBarStyle();

    ReactDom.render(element, this.domElement);
  }

  protected onInit(): Promise<void> {
    // PnPjs is initialised once here and passed down through React context.
    this._services = createServices(spfi().using(SPFx(this.context)));
    this._isSiteOwner = this._computeIsSiteOwner();
    this._injectChromeOverride();
    this._applyCommandBarStyle();
    return this._getEnvironmentMessage().then(message => {
      this._environmentMessage = message;
    });
  }

  /** ManageWeb permission or site admin, computed once. False on any error. */
  private _computeIsSiteOwner(): boolean {
    try {
      const pageContext = this.context.pageContext;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const legacy: any = pageContext.legacyPageContext;
      return pageContext.web.permissions.hasPermission(SPPermission.manageWeb) || !!(legacy && legacy.isSiteAdmin);
    } catch {
      return false;
    }
  }

  /** Hides SharePoint's own chrome so the web part can fill the viewport. Added once; the fixed id prevents duplicates. Skipped in edit mode. */
  private _injectChromeOverride(): void {
    if (this.displayMode === DisplayMode.Edit) {
      this._removeStyle('defaultChromeOverride');
      return;
    }
    if (document.getElementById('defaultChromeOverride')) { return; }
    const style = document.createElement('style');
    style.id = 'defaultChromeOverride';
    style.textContent =
      '#SuiteNavPtWrapper, #SuiteNavWrapper, #spSiteHeader, #sp-appBar, #spSiteFooter, .spSiteFooter, ' +
      '[data-automation-id="pageFooter"], [data-automationid="SiteFooter"] { display: none !important; }';
    document.head.appendChild(style);
  }

  /** Hides the native command bar, or shows it below the app's own fixed header. Left alone in edit mode. */
  private _applyCommandBarStyle(): void {
    if (this.displayMode === DisplayMode.Edit) {
      this._removeStyle('hideCommandBar');
      return;
    }
    let style = document.getElementById('hideCommandBar');
    if (!style) {
      style = document.createElement('style');
      style.id = 'hideCommandBar';
      document.head.appendChild(style);
    }
    style.textContent = this._isCommandBarVisible
      ? '#spCommandBar { margin-top: ' + HEADER_HEIGHT + 'px !important; }'
      : '#spCommandBar { display: none !important; }';
  }

  /** Flips the native command bar and returns whether it is now visible. */
  private _toggleCommandBar = (): boolean => {
    this._isCommandBarVisible = !this._isCommandBarVisible;
    this._applyCommandBarStyle();
    return this._isCommandBarVisible;
  }

  private _removeStyle(id: string): void {
    const style = document.getElementById(id);
    if (style && style.parentNode) { style.parentNode.removeChild(style); }
  }



  private _getEnvironmentMessage(): Promise<string> {
    if (!!this.context.sdks.microsoftTeams) { // running in Teams, office.com or Outlook
      return this.context.sdks.microsoftTeams.teamsJs.app.getContext()
        .then(context => {
          let environmentMessage: string = '';
          switch (context.app.host.name) {
            case 'Office': // running in Office
              environmentMessage = this.context.isServedFromLocalhost ? strings.AppLocalEnvironmentOffice : strings.AppOfficeEnvironment;
              break;
            case 'Outlook': // running in Outlook
              environmentMessage = this.context.isServedFromLocalhost ? strings.AppLocalEnvironmentOutlook : strings.AppOutlookEnvironment;
              break;
            case 'Teams': // running in Teams
            case 'TeamsModern':
              environmentMessage = this.context.isServedFromLocalhost ? strings.AppLocalEnvironmentTeams : strings.AppTeamsTabEnvironment;
              break;
            default:
              environmentMessage = strings.UnknownEnvironment;
          }

          return environmentMessage;
        });
    }

    return Promise.resolve(this.context.isServedFromLocalhost ? strings.AppLocalEnvironmentSharePoint : strings.AppSharePointEnvironment);
  }

  protected onThemeChanged(currentTheme: IReadonlyTheme | undefined): void {
    if (!currentTheme) {
      return;
    }

    this._isDarkTheme = !!currentTheme.isInverted;
    const {
      semanticColors
    } = currentTheme;

    if (semanticColors) {
      this.domElement.style.setProperty('--bodyText', semanticColors.bodyText || null);
      this.domElement.style.setProperty('--link', semanticColors.link || null);
      this.domElement.style.setProperty('--linkHovered', semanticColors.linkHovered || null);
    }

  }

  protected onDispose(): void {
    this._removeStyle('defaultChromeOverride');
    this._removeStyle('hideCommandBar');
    ReactDom.unmountComponentAtNode(this.domElement);
  }

  protected get dataVersion(): Version {
    return Version.parse('1.0');
  }

  protected getPropertyPaneConfiguration(): IPropertyPaneConfiguration {
    return {
      pages: [
        {
          header: {
            description: strings.PropertyPaneDescription
          },
          groups: [
            {
              groupName: strings.BasicGroupName,
              groupFields: [
                PropertyPaneTextField('description', {
                  label: strings.DescriptionFieldLabel
                }),
                PropertyPaneTextField('companyName', {
                  label: 'Company name'
                })
              ]
            }
          ]
        }
      ]
    };
  }
}
