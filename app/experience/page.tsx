'use client';

import React, { useState } from 'react';
import { ProfileLinksBar } from '@/components/ProfileLinksBar';
import { ExperienceTimeline } from '@/components/ExperienceTimeline';
import { Search, X } from 'lucide-react';

export default function ExperiencePage() {
  const [searchQuery, setSearchQuery] = useState('');

  return (
    <div className="space-y-4 pb-12">
      <ProfileLinksBar />

      <div className="relative">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400 pointer-events-none" />
        <input
          id="experience-search"
          name="experience-search"
          type="text"
          placeholder="Search roles, companies, skills, or letters…"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full pl-10 pr-10 py-2 rounded-xl bg-white border border-zinc-200 text-base sm:text-xs placeholder:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-zinc-900 shadow-2xs min-h-[44px]"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            className="absolute right-1 top-1/2 -translate-y-1/2 w-11 h-11 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-zinc-700 transition-colors"
            aria-label="Clear search"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <ExperienceTimeline sectionMode="work" searchQuery={searchQuery} />
    </div>
  );
}
