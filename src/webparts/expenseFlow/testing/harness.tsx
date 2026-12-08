import '../testing/mockPnp';
import * as React from 'react';
import { render, RenderResult, waitFor } from '@testing-library/react';
import ExpenseFlow from '../components/ExpenseFlow';
import { createServices } from '../services';
import { FakeSharePoint } from './fakeSharePoint';
import { buildSite } from './seed';

export interface IApp extends RenderResult { site: FakeSharePoint; }

/** Renders the REAL app (shell, providers, router, views, services) over the in-memory site, as the given user. */
export async function renderApp(userId: number, opts: { isSiteOwner?: boolean; site?: FakeSharePoint; deepLinkExpenseId?: number; deepLink?: string } = {}): Promise<IApp> {
  const site = opts.site || buildSite();
  site.currentUserId = userId;
  const services = createServices(site.asSpfi());
  const result = render(
    <ExpenseFlow
      description="" isDarkTheme={false} environmentMessage="" userDisplayName="Test" domElement={document.createElement('div')}
      onEditPage={() => false} isSiteOwner={!!opts.isSiteOwner} isEditMode={false} services={services} companyName="Acme" deepLink={opts.deepLink !== undefined ? opts.deepLink : opts.deepLinkExpenseId !== undefined ? String(opts.deepLinkExpenseId) : undefined}
    />
  );
  // Wait for the role lookup to finish (the sidebar appears once access is known).
  await waitFor(() => { if (!result.container.ownerDocument.querySelector('nav[aria-label="Main"]')) { throw new Error('shell not ready'); } }, { timeout: 5000 });
  return { ...result, site };
}
