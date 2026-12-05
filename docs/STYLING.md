# Styling and accessibility

## One token file

Every colour, space, type size, radius and shadow comes from `src/webparts/expenseFlow/styles/_tokens.scss`. Import it with `@import '../../styles/tokens';`. Do not hard-code values in components.

| Token group | Notes |
| --- | --- |
| Colour | "Finora" soft-blue theme: pale blue page `#f2f6fc`, white cards and a floating white sidebar, one blue accent `#2563eb`, text `#16233b`. KPI tiles use four pastel tints (blue, green, amber, rose). |
| Status | Each status has a background and a darker text colour (grey, blue, amber, green, teal, red, orange). |
| Space | 4px base: 4, 8, 12, 16, 24, 32, 48. |
| Type | Segoe UI stack; 12, 13, 14, 16, 20, 26px. |
| Shape | Radius 10px (controls), 16px (cards) and 20px (sidebar); two soft blue-tinted shadows. |
| Layout | Sidebar 232px, collapsed 64px; breakpoints 1000px (tablet) and 700px (narrow). |
| Mixins | `focus-ring`, `card`, `visually-hidden`, `reduced-motion`. |

## Shared components

In `components/common/`: Card, KpiTile, Button, StatusChip, StatusIcon, Tabs, Dialog, FormField, PersonAvatar, FileUpload, Toast, Skeleton, EmptyState, ErrorBar, Notice, DataTable. Screens should compose these rather than new markup. SCSS is in CSS modules (`*.module.scss`).

Status chip colours:

| Status | Colour |
| --- | --- |
| Draft | grey |
| Submitted | blue |
| Awaiting Approval | amber |
| Approved | green |
| Reimbursed | teal |
| Rejected | red |
| Returned for Changes | orange |
| Missing Receipt | red outline |
| Policy Flag | amber outline |

The chip always shows the status as text.

## Accessibility rules the code follows

- **Contrast:** all text and background pairs in the tokens were checked at 4.5:1 or better (lowest: white on the blue accent, 5.17:1). Chart colours are graphics (3:1) and every chart has a text legend or table.
- **Not colour alone:** states use text plus a shape. `StatusIcon` is a tick, triangle or cross with an accessible name. The lifecycle bar uses tick, dot, ring and cross with a text note. Unread notifications carry an "Unread" tag. Charts use labels, values and different line styles and point shapes.
- **Focus:** every interactive control shows a visible focus ring (`focus-ring`). There is a "Skip to content" link, and a landmark for the sidebar, main content and header.
- **Keyboard:** tabs use arrow keys, Home and End; clickable table rows open on Enter or Space; dialogs trap focus.
- **Forms:** each field has a label, hint and error wired with `aria-describedby`; errors use `role="alert"`; invalid submits move focus to an error summary.
- **Motion:** `prefers-reduced-motion` switches off animation (skeletons, transitions, and the line chart).
- **Responsive:** the sidebar collapses to icons below 1000px; grids stack at 1000px and 700px.
- **States:** every data screen has a skeleton while loading, an empty state, and an error bar with **Retry**.
- **Formats:** money uses the `DefaultCurrency` setting; dates use the user's locale.

## Full-screen layout

The web part removes the SharePoint suite bar, site header, footer and canvas width limits so it fills the window. It uses injected `<style>` elements with `[class*="..."]` selectors, portals the header to `document.body`, and uses `position: fixed` for the shell. **These selectors depend on SharePoint's generated class names and can break when Microsoft changes the page.** In edit mode the chrome styles are removed and the app renders in normal flow with a notice. The "Edit page" button (site owners only) toggles SharePoint's command bar.

## What has not been verified

The design board was not available, so layout follows the written description. No screen has been checked in a real browser or with a screen reader; the contrast figures come from a script over the token values.
