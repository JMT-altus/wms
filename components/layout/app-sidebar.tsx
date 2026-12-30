"use client";

import type { CSSProperties } from "react";
import { PoweredByAltus } from "@/components/layout/powered-by";
import { usePathname } from "next/navigation";
import Link from "next/link";
import type { Route } from "next";
import {
  LayoutDashboard, ListTodo, CalendarDays, FolderKanban, SquareKanban, Target,
  CalendarCheck, CalendarRange, Award, IndianRupee, Wallet, Receipt, CalendarOff,
  Contact, Sparkles, GraduationCap, LayoutGrid, Users, ScrollText,
  BookOpen, Share2, Gauge, ListChecks, MessageSquare, Settings, ArrowLeft, Plus, Archive,
} from "lucide-react";
import { moduleForPath, type ModuleNavItem } from "@/lib/nav-modules";
import { RAIL_WIDTH, RAIL_WIDTH_COLLAPSED, useRailCollapsed } from "./rail-collapse";
import { RailToggle } from "./rail-toggle";
import { NavHistoryButtons } from "./nav-history-buttons";
import { RailGroup } from "./rail-group";
import { isLightChrome } from "@/lib/chrome-theme";

/**
 * The workspace's left rail — the module nav that used to be a pill row in the
 * header.
 *
 * Built to match components/masters/masters-sidebar.tsx: same navy panel, same
 * width, same active-row treatment, same "Back to Hub" footer. The difference
 * is that this one is module-aware — it renders whichever module the current
 * path belongs to, so the items change as you move between WMS, Employees,
 * Incentive Tracker and Training, exactly as the pill row did.
 *
 * The accent comes from each module's own `accent` in lib/nav-modules.ts, so
 * WMS stays blue, Employees teal, Incentive indigo and Training cyan — the same
 * colours their hub tiles already use.
 */

const ICONS: Record<string, typeof LayoutDashboard> = {
  LayoutDashboard, ListTodo, CalendarDays, FolderKanban, SquareKanban, Target,
  CalendarCheck, CalendarRange, Award, IndianRupee, Wallet, Receipt, CalendarOff,
  Contact, Sparkles, GraduationCap, LayoutGrid, Users, ScrollText,
  BookOpen, Share2, Gauge, ListChecks, MessageSquare, Settings, Archive,
};

/** Hidden where the pill row was also absent — the hub has its own launcher. */
export function shouldHideRail(pathname: string): boolean {
  return pathname === "/hub" || pathname.includes("/focus");
}

export function AppSidebar({
  activeTasks,
  archivedTasks,
  isAdmin,
  capabilities = [],
  userMenu,
}: {
  activeTasks: number;
  archivedTasks: number;
  isAdmin: boolean;
  /** Permission-matrix keys the signed-in user holds; gates nav items that declare `requires`. */
  capabilities?: readonly string[];
  /** The signed-in user's menu, rendered into the rail's foot. Passed as a
   *  slot because this is a client component and the menu is a server one. */
  userMenu?: React.ReactNode;
}) {
  const pathname = usePathname();
  const collapsed = useRailCollapsed();
  if (shouldHideRail(pathname)) return null;

  const mod = moduleForPath(pathname);
  // White-and-blue shell for WMS; the other modules keep the navy rail.
  const light = isLightChrome(pathname);
  const accent = `linear-gradient(135deg, ${mod.accent.from} 0%, ${mod.accent.to} 100%)`;
  const allowed = (i: { adminOnly?: boolean; requires?: string }) => (!i.adminOnly || isAdmin) && (!i.requires || capabilities.includes(i.requires));
  // A group shows only the children the person may open, and disappears when there are none.
  const items = mod.items
    .filter(allowed)
    .map((i) => (i.children ? { ...i, children: i.children.filter(allowed) } : i))
    .filter((i) => !i.children || i.children.length > 0);

  function isActive(item: ModuleNavItem): boolean {
    if (item.href === "/") return pathname === "/";
    // `match`: other routes that belong to this item (e.g. Incentive Management's category screens).
    if (!pathname.startsWith(item.href) && !item.match?.some((m) => pathname.startsWith(m))) return false;
    if (item.notMatch?.some((n) => pathname.startsWith(n))) return false;
    return true;
  }

  return (
    <aside
      data-module={mod.id}
      // `rail-navy` is the shared navy surface (globals.css) — the same
      // gradient, blur and accent hairline the header uses, rotated to run
      // down the rail so the two read as one continuous plane.
      className={`module-rail fixed left-0 top-0 z-40 h-screen flex flex-col max-md:hidden transition-[width] duration-200 ${
        light ? "chrome-light rail-navy rail-light" : "header-dark rail-navy"
      }`}
      // The accent hairline down the rail's right edge and the module chip
      // below both read these, so the whole rail shifts colour with the
      // module rather than each piece re-deriving the gradient.
      style={
        {
          width: collapsed ? RAIL_WIDTH_COLLAPSED : RAIL_WIDTH,
          "--module-accent-from": mod.accent.from,
          "--module-accent-to": mod.accent.to,
        } as CSSProperties
      }
    >

      <div className="relative flex flex-col h-full overflow-hidden">
        <div className={`relative shrink-0 pb-3 ${collapsed ? "px-2.5 pt-3.5" : "px-3.5"}`}>
          <div
            className={`flex gap-2 ${collapsed ? "flex-col items-center" : "items-stretch"}`}
            // Expanded, the block is exactly the header's height, so the line
            // under the mark sits on the header's own bottom edge and the two
            // read as one line turning the corner.
            style={collapsed ? undefined : { height: "var(--app-header-h)" }}
          >
            {/* Logo only. The module name used to sit beside it as a small
                uppercase pill AND again as the line below — the same word
                twice, and the long names ("Targets & Forecasts") had to wrap
                inside the plate to fit. Now the plate carries the mark and
                the name gets its own accent block underneath. */}
            {/* Back / Forward, immediately before the mark. Expanded only:
                collapsed the rail is 64px of icons, which two circles and a
                logo cannot share — the toggle beside them is the way out of
                that state. */}
            {!collapsed && <NavHistoryButtons compact />}

            {/* The mark is the way back to the hub — the same destination as the
                "Back to Hub" footer, on the thing people reach for first. */}
            <Link
              href={"/hub" as Route}
              title="Back to Hub"
              className="flex items-center justify-center brand-plate rounded-lg px-2 py-1.5 min-w-0 flex-1"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/logo-mark.png"
                alt="JMT Drive Solutions"
                className="shrink-0"
                style={{ height: collapsed ? 22 : 30, width: "auto", display: "block" }}
              />
            </Link>

            {/* Counterweight. The pills take 52px off the left, so without a
                matching gap on the right the plate — and the mark centred
                inside it — would sit off-centre in the rail. The collapse
                toggle is absolutely positioned into this same space, so the
                spacer costs no width it wasn't already giving up. */}
            {!collapsed && (
              <span aria-hidden className="shrink-0" style={{ width: 52 }} />
            )}
            <RailToggle light={light} className={collapsed ? "mt-2" : "rail-toggle-in-band absolute right-3.5 z-10"} />
          </div>
          {!collapsed && (
            <>
              <p className={`module-chip text-[12.5px] mt-2.5 px-2.5 py-1.5 rounded-lg font-bold leading-[1.25] ${light ? "" : "text-white"}`}>
                {mod.label}
              </p>
              {/* The WMS rail drops the description; other modules keep theirs. */}
              {!light && <p className="text-[11.5px] mt-1.5 leading-snug text-white/50">{mod.tagline}</p>}
            </>
          )}
        </div>

        <nav aria-label="Primary" className="px-2.5 flex flex-col gap-0.5 flex-1 overflow-y-auto min-h-0">
          {items.map((item) => {
            const Icon = ICONS[item.icon] ?? LayoutDashboard;
            if (item.children) {
              return (
                <RailGroup
                  key={item.href}
                  item={item}
                  Icon={Icon}
                  pathname={pathname}
                  accent={accent}
                  collapsed={collapsed}
                  light={light}
                />
              );
            }
            const active = isActive(item);
            const count = item.taskCount
              ? activeTasks
              : item.archivedCount
                ? archivedTasks
                : undefined;
            return (
              <Link
                key={item.href}
                href={item.href as Route}
                aria-current={active ? "page" : undefined}
                title={collapsed ? item.label : undefined}
                className={`group relative flex items-center gap-2.5 py-2 rounded-lg transition-all ${
                  collapsed ? "px-0 justify-center" : "px-2.5"
                }`}
                style={
                  light
                    ? active
                      ? { background: "#0076D9", color: "#ffffff", boxShadow: "0 4px 10px -4px rgba(0,118,217,0.55)" }
                      : { color: "#314155" }
                    : active
                      ? {
                          background: "rgba(255,255,255,0.12)",
                          color: "#ffffff",
                          boxShadow: `inset 3px 0 0 ${mod.accent.from}`,
                        }
                      : { color: "rgba(255,255,255,0.80)" }
                }
              >
                {!active && (
                  <span
                    aria-hidden
                    className="absolute inset-0 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity"
                    style={{ background: light ? "#ECF4FE" : "rgba(255,255,255,0.06)" }}
                  />
                )}
                <Icon
                  size={16}
                  strokeWidth={2.2}
                  className="relative shrink-0"
                  style={{
                    color: light
                      ? active ? "#ffffff" : "#62758a"
                      : active ? "rgba(255,255,255,0.95)" : "rgba(255,255,255,0.65)",
                  }}
                />
                {!collapsed && (
                  <span className="relative flex-1 min-w-0 text-[13.5px] font-medium truncate">
                    {item.label}
                  </span>
                )}
                {count !== undefined && count > 0 && (
                  // Collapsed, the badge rides the icon's top-right corner —
                  // the count is the one thing on this row worth keeping when
                  // the label goes.
                  <span
                    className={`shrink-0 rounded-full text-[10px] font-bold tabular-nums ${
                      collapsed
                        ? "absolute top-1 right-1.5 px-1 leading-[14px]"
                        : "relative px-1.5 py-0.5 text-[11px]"
                    }`}
                    style={
                      light
                        ? {
                            background: active ? "rgba(255,255,255,0.25)" : "#E6EFFA",
                            color: active ? "#fff" : "#0055A1",
                          }
                        : {
                            background: active ? "rgba(255,255,255,0.22)" : "rgba(255,255,255,0.16)",
                            color: active ? "#fff" : "rgba(255,255,255,0.80)",
                          }
                    }
                  >
                    {count}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        {mod.id === "hr" && (
          <div className="px-2.5 pt-2 shrink-0">
            <Link
              href={"/hr/help-desk?new=1" as Route}
              title="New Request"
              className="flex h-9 items-center justify-center gap-1.5 rounded-lg text-[13.5px] font-semibold text-white"
              style={{ background: "linear-gradient(180deg, #1583e6 0%, #0b69c7 100%)" }}
            >
              <Plus size={16} strokeWidth={2.4} aria-hidden />
              {!collapsed && "New Request"}
            </Link>
          </div>
        )}

        {/* Foot of the rail — who is signed in. This replaced a "Back to Hub"
            link, which was a second door to the destination the mark at the
            top of the rail already opens; the identity had nowhere to live
            except a bare circle in the header. Collapsed, the rail is too
            narrow for a name, so it falls back to that link. */}
        <div className="px-2.5 pb-3 pt-2 shrink-0" style={{ borderTop: light ? "1px solid #E2E8F0" : "1px solid rgba(255,255,255,0.10)" }}>
          <PoweredByAltus light={light} collapsed={collapsed} />
          {/* On the white WMS shell the account menu is in the header, so the foot
              falls back to the plain "Back to Hub" link, as it does when collapsed. */}
          {collapsed || !userMenu || light ? (
            <Link
              href={"/hub" as Route}
              title="Back to Hub"
              className={`group flex items-center gap-2.5 py-2.5 rounded-lg text-[14px] transition-colors ${
                light
                  ? "text-slate-600 hover:text-slate-900 hover:bg-[#ECF4FE]"
                  : "text-white/75 hover:text-white hover:bg-white/[0.06]"
              } ${collapsed ? "px-0 justify-center" : "px-3.5"}`}
            >
              <ArrowLeft size={16} strokeWidth={2.2} className="transition-transform group-hover:-translate-x-0.5" />
              {!collapsed && "Back to Hub"}
            </Link>
          ) : (
            userMenu
          )}
        </div>
      </div>
    </aside>
  );
}

/**
 * Shifts the page over to clear the fixed rail. A client component because the
 * rail hides itself on /hub and focus mode, and the offset has to disappear
 * with it — the layout that renders this is a server component and can't read
 * the pathname.
 */
export function AppSidebarOffset({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const collapsed = useRailCollapsed();
  if (shouldHideRail(pathname)) return <>{children}</>;
  return (
    <div
      className="app-rail-offset transition-[padding] duration-200"
      // Which module the page belongs to — a styling hook only (module-scoped CSS in globals.css, e.g. Employees).
      data-module={moduleForPath(pathname).id}
      style={
        {
          // Consumed by the md-and-up rule in globals.css — below md the rail
          // is hidden and the page must not be indented at all.
          "--app-rail-w": `${collapsed ? RAIL_WIDTH_COLLAPSED : RAIL_WIDTH}px`,
        } as CSSProperties
      }
    >
      {children}
    </div>
  );
}
