'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  GitBranchIcon,
  PaperResumeIcon,
  ClockHistoryIcon,
} from '@/components/SvgIcons';
import {
  Plus,
  Settings,
  Briefcase,
  FolderGit2,
  ClipboardList,
  ShieldCheck,
} from 'lucide-react';
import clsx from 'clsx';

export function TabBar() {
  const pathname = usePathname();

  const mobileNavItems = [
    {
      href: '/',
      label: 'Resumes',
      icon: PaperResumeIcon,
      match: (p: string | null) =>
        p === '/' || p?.startsWith('/branch') || p?.startsWith('/view') || p === '/add',
    },
    {
      href: '/experience',
      label: 'Exp',
      icon: Briefcase,
      match: (p: string | null) => p?.startsWith('/experience') ?? false,
    },
    {
      href: '/projects',
      label: 'Projects',
      icon: FolderGit2,
      match: (p: string | null) => p?.startsWith('/projects') ?? false,
    },
    {
      href: '/legal',
      label: 'Legal',
      icon: ShieldCheck,
      match: (p: string | null) => p?.startsWith('/legal') ?? false,
    },
    {
      href: '/applications',
      label: 'Track',
      icon: ClipboardList,
      match: (p: string | null) => p?.startsWith('/applications') ?? false,
    },
  ];

  const desktopLinks = [
    {
      href: '/',
      label: 'Resumes',
      icon: PaperResumeIcon,
      active:
        pathname === '/' ||
        pathname?.startsWith('/branch') ||
        pathname?.startsWith('/view'),
    },
    {
      href: '/experience',
      label: 'Experience',
      icon: Briefcase,
      active: pathname?.startsWith('/experience'),
    },
    {
      href: '/projects',
      label: 'Projects',
      icon: FolderGit2,
      active: pathname?.startsWith('/projects'),
    },
    {
      href: '/legal',
      label: 'Legal & Govt',
      icon: ShieldCheck,
      active: pathname?.startsWith('/legal'),
    },
    {
      href: '/applications',
      label: 'Job Tracker',
      icon: ClipboardList,
      active: pathname?.startsWith('/applications'),
    },
    {
      href: '/trash',
      label: 'Archive / Trash',
      icon: ClockHistoryIcon,
      active: pathname === '/trash',
    },
    {
      href: '/settings',
      label: 'Settings & Sync',
      icon: Settings,
      active: pathname === '/settings',
    },
  ];

  return (
    <>
      {/* Mobile Bottom Dock */}
      <nav
        aria-label="Mobile Navigation"
        className="fixed bottom-3 left-3 right-3 z-40 lg:hidden pb-safe"
      >
        <div className="bg-white/95 backdrop-blur-md rounded-2xl border border-zinc-200/90 shadow-floating grid grid-cols-5 h-16 max-w-md mx-auto px-1">
          {mobileNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = item.match(pathname);

            return (
              <Link
                key={item.href}
                href={item.href}
                className={clsx(
                  'relative flex flex-col items-center justify-center min-w-[44px] min-h-[44px] py-1.5 rounded-xl transition-colors',
                  isActive ? 'text-zinc-950 font-semibold' : 'text-zinc-400 hover:text-zinc-700'
                )}
              >
                <Icon size={18} />
                <span className="text-[10px] sm:text-[11px] leading-tight font-mono mt-0.5 truncate max-w-full px-0.5">
                  {item.label}
                </span>
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-1 w-4 h-0.5 rounded-full bg-zinc-950 transition-opacity duration-100"
                  />
                )}
              </Link>
            );
          })}
        </div>
      </nav>

      {/* Desktop Left Rail Navigation (≥1024px) */}
      <aside
        aria-label="Desktop Navigation"
        className="hidden lg:flex fixed top-0 bottom-0 left-0 w-64 bg-white border-r border-zinc-200 flex-col justify-between p-6 z-40"
      >
        <div className="space-y-6">
          {/* Logo / App Name */}
          <Link href="/" className="flex items-center gap-2.5 px-2 group">
            <div className="w-8 h-8 rounded-lg bg-zinc-950 text-white flex items-center justify-center font-mono font-bold text-sm shadow-subtle group-hover:bg-zinc-800 transition-colors">
              <GitBranchIcon size={16} />
            </div>
            <div>
              <h1 className="font-bold text-base font-mono text-zinc-900 tracking-tight leading-none">
                storr.
              </h1>
              <span className="text-[10px] font-mono text-zinc-400">career version hub</span>
            </div>
          </Link>

          {/* Quick Commit Action */}
          <div className="pt-1">
            <Link
              href="/add"
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-zinc-950 text-white font-medium text-xs shadow-xs hover:bg-zinc-800 active:scale-98 transition-all min-h-[44px]"
            >
              <Plus size={15} strokeWidth={2.5} />
              <span>Add Resume</span>
            </Link>
          </div>

          {/* Nav Links */}
          <nav className="space-y-1 pt-2">
            {desktopLinks.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={clsx(
                    'flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-mono font-medium transition-colors min-h-[40px]',
                    item.active
                      ? 'bg-zinc-100 text-zinc-950 font-semibold'
                      : 'text-zinc-600 hover:text-zinc-950 hover:bg-zinc-50'
                  )}
                >
                  <Icon size={16} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="border-t border-zinc-100 pt-4 px-2 text-[11px] font-mono text-zinc-400">
          <p>storr. v2.0</p>
          <p className="text-[10px] text-zinc-400">Career & Version Vault</p>
        </div>
      </aside>
    </>
  );
}

