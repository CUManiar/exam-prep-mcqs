"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Award,
  BarChart3,
  BookOpen,
  GraduationCap,
  Layers,
  LayoutDashboard,
  ListChecks,
  LogIn,
  LogOut,
  Menu,
  Moon,
  X,
  Sun,
} from "lucide-react";
import { useApp } from "../context/AppContext";
import { NotificationCenter } from "./NotificationCenter";
import { ProfileSettingsModal } from "./ProfileSettingsModal";

const primary = [
  {
    href: "/",
    label: "Home",
    icon: LayoutDashboard,
  },
  {
    href: "/papers",
    label: "Prelims",
    icon: BookOpen,
  },
  {
    href: "/mains",
    label: "Mains",
    icon: Award,
  },
  {
    href: "/revision",
    label: "Revision",
    icon: GraduationCap,
  },
];

const secondary = [
  { href: "/history", label: "Analytics", icon: BarChart3 },
  { href: "/syllabus", label: "Syllabus", icon: ListChecks },
  { href: "/misc", label: "Study aids", icon: Layers },
];

const mobileLinks = primary.filter((item) => item.href !== "/mains");
const moreLinks = [
  ...primary.filter((item) => item.href === "/mains"),
  ...secondary,
];

export function Navbar() {
  const pathname = usePathname() || "/";
  const {
    currentUser,
    handleSignOut,
    openAuthModal,
    theme,
    setTheme,
    notifications,
  } = useApp();
  const [showProfile, setShowProfile] = useState(false);
  const menu = useRef<HTMLDialogElement>(null);
  function navItem(
    { href, label, icon: Icon }: (typeof primary)[number],
    mobile = false,
  ) {
    const active = pathname === href || pathname.startsWith(href + "/");
    const style = mobile ? "app-mobile-nav-link" : "app-nav-link";
    const content = (
      <>
        <Icon aria-hidden="true" />
        <span>{label}</span>
      </>
    );
    if (!currentUser && href !== "/" && href !== "/mains") {
      return (
        <button
          key={href}
          type="button"
          className={style}
          onClick={() => {
            menu.current?.close();
            openAuthModal();
          }}
        >
          {content}
        </button>
      );
    }
    return (
      <Link
        key={href}
        href={href}
        onClick={() => menu.current?.close()}
        className={style + (active ? " is-active" : "")}
        aria-current={active ? "page" : undefined}
      >
        {content}
      </Link>
    );
  }

  const unreadCount =
    notifications?.reduce(
      (count, notification) => count + (notification.read ? 0 : 1),
      0,
    ) || 0;

  if (pathname.startsWith("/exam") || pathname.match(/^\/history\/[^/]+$/)) {
    return null;
  }

  return (
    <>
      <header className="app-header print:hidden">
        <div className="app-header-inner">
          {/* Brand Logo & Title */}
          <Link
            href="/"
            className="app-brand"
            aria-label="UPSC Prep Hub overview"
          >
            <span className="app-brand-mark">
              <img src="/favicon.svg" alt="UPSC Prep Hub" />
            </span>
            <span className="min-w-0">
              <span className="app-brand-name">UPSC Prep Hub</span>
            </span>
          </Link>
          <nav className="app-primary-nav" aria-label="Main navigation">
            {[...primary, ...secondary].map((item) => navItem(item))}
          </nav>

          {/* Action Tools & User Profile */}
          <div className="app-header-actions">
            {/* Quick Reading Theme Toggle: Shown on desktop/tablet, inside side opener on mobile */}
            {currentUser && (
              <button
                type="button"
                onClick={() => {
                  const nextTheme =
                    theme === "light"
                      ? "sepia"
                      : theme === "sepia"
                        ? "dark"
                        : "light";
                  setTheme(nextTheme);
                }}
                title={`Switch visual comfort theme (Current: ${theme})`}
                aria-label={`Switch visual comfort theme. Current theme: ${theme}`}
                className="hidden md:flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors cursor-pointer"
              >
                {theme === "light" ? (
                  <Sun className="h-4 w-4 text-amber-500" />
                ) : theme === "sepia" ? (
                  <BookOpen className="h-4 w-4 text-amber-700" />
                ) : (
                  <Moon className="h-4 w-4 text-indigo-400" />
                )}
              </button>
            )}

            {/* Notifications: Shown on desktop/tablet, inside side opener on mobile */}
            {currentUser && (
              <div className="hidden md:block">
                <NotificationCenter />
              </div>
            )}

            {currentUser ? (
              <button
                type="button"
                className="app-account-button relative"
                onClick={() => setShowProfile(true)}
                aria-label="Open account and preferences"
              >
                <span className="app-account-avatar" aria-hidden="true">
                  {(
                    currentUser.user_metadata?.full_name ||
                    currentUser.email ||
                    "A"
                  )
                    .charAt(0)
                    .toUpperCase()}
                </span>
                <span className="app-account-label hidden sm:inline">
                  Account
                </span>
                {unreadCount > 0 && (
                  <span className="md:hidden absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-rose-500 text-[9px] font-bold text-white shadow-xs">
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </button>
            ) : (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  className="app-sign-in"
                  onClick={openAuthModal}
                >
                  <LogIn aria-hidden="true" />
                  <span>Sign in</span>
                </button>
              </div>
            )}
            {currentUser && (
              <button
                type="button"
                className="md:hidden flex items-center gap-1 min-h-11 px-2 text-xs font-semibold text-slate-700 rounded-lg hover:bg-slate-100"
                onClick={handleSignOut}
              >
                <LogOut size={16} aria-hidden="true" />
                Sign out
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Bottom Navigation */}
      <nav
        className="app-mobile-nav print:hidden"
        aria-label="Mobile bottom navigation"
      >
        {mobileLinks.map((item) => navItem(item, true))}
        <button
          type="button"
          aria-haspopup="dialog"
          aria-controls="study-menu"
          onClick={() => menu.current?.showModal()}
          className={`app-mobile-nav-link ${moreLinks.some((item) => pathname === item.href) ? "is-active" : ""}`}
        >
          <Menu aria-hidden="true" />
          <span>More</span>
        </button>
      </nav>
      <dialog
        id="study-menu"
        ref={menu}
        aria-labelledby="study-title"
        className="study-menu bg-white text-slate-900"
        onClick={(event) => {
          if (event.target === event.currentTarget) menu.current?.close();
        }}
      >
        <div className="p-4">
          <div className="flex items-center justify-between">
            <h2 id="study-title" className="text-lg font-semibold">
              Study tools
            </h2>
            <button
              type="button"
              className="grid h-11 w-11 place-items-center"
              aria-label="Close study tools"
              onClick={() => menu.current?.close()}
            >
              <X size={20} />
            </button>
          </div>
          <nav aria-label="Study tools">
            {moreLinks.map((item) => navItem(item))}
          </nav>
        </div>
      </dialog>
      <ProfileSettingsModal
        isOpen={showProfile}
        onClose={() => setShowProfile(false)}
      />
    </>
  );
}
