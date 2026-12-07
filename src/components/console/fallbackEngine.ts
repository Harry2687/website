import aboutData from '../../data/about.json';
import careerData from '../../data/career.json';
import educationData from '../../data/education.json';
import researchData from '../../data/research.json';
import { formatDuration, getAge, getInclusiveMonths, getLocalIsoDate } from './dateUtils';
import { PRESETS } from './presets';
import type { QueryPresetId } from './types';

export interface FallbackQueryResult {
  rows: Record<string, any>[];
  columns: string[];
}

type RowBuilder = (sqlQuery?: string) => Record<string, any>[];

const latestRole = () =>
  [...careerData].sort((a, b) =>
    (b.start_date ?? '9999-12-31').localeCompare(a.start_date ?? '9999-12-31')
  )[0];

// Builders for shipped presets. Each mirrors its preset SQL output exactly.
const buildAbout: RowBuilder = () => {
  const profile = aboutData[0];
  if (!profile) return [];
  return [
    {
      name: profile.name,
      location: latestRole()?.location ?? null,
      contact: profile.contact,
      age: getAge(profile.date_of_birth),
      photo: profile.photo || '/profile.jpg',
    },
  ];
};

const buildExperience: RowBuilder = () =>
  careerData.map((c) => ({
    role: c.role,
    company: c.company,
    location: c.location,
    start_date: c.start_date,
    end_date: c.end_date ?? null,
    domain: c.domain,
  }));

interface EducationResearchRow {
  institution: string;
  qualification: string;
  start_date: string;
  end_date: string;
  thesis_title: string | null;
  link: string | null;
}

const buildEducationResearch: RowBuilder = (): EducationResearchRow[] =>
  educationData
    .flatMap((e): EducationResearchRow[] => {
      // Mirrors a SQL LEFT JOIN: one row per matching research entry, or a single null row.
      const matches = researchData.filter((res) => res.institution === e.institution);
      if (matches.length === 0) {
        return [
          {
            institution: e.institution,
            qualification: e.qualification,
            start_date: e.start_date,
            end_date: e.end_date,
            thesis_title: null,
            link: null,
          },
        ];
      }
      return matches.map((r) => ({
        institution: e.institution,
        qualification: e.qualification,
        start_date: e.start_date,
        end_date: e.end_date,
        thesis_title: r.title,
        link: r.link,
      }));
    })
    .sort((a, b) => b.start_date.localeCompare(a.start_date));

const buildUnifiedTimeline: RowBuilder = () => {
  const dob = aboutData[0]?.date_of_birth;
  const items = [
    ...careerData.map((c) => ({
      organization: c.company,
      title: c.role,
      location: c.location,
      track: 'Industry',
      start_date: c.start_date,
      end_date: c.end_date,
    })),
    ...educationData.map((e) => ({
      organization: e.institution,
      title: e.qualification,
      location: e.location,
      track: 'Academic',
      start_date: e.start_date,
      end_date: e.end_date,
    })),
  ].sort((a, b) => b.start_date.localeCompare(a.start_date));

  return items.map((item) => ({
    organization: item.organization,
    title: item.title,
    location: item.location,
    track: item.track,
    dates: `${item.start_date} to ${item.end_date || 'Present'}`,
    age_at_start: dob ? getAge(dob, item.start_date) : null,
    duration: formatDuration(getInclusiveMonths(item.start_date, item.end_date)),
  }));
};

// Heuristic builders for arbitrary user SQL that does not match a preset.
const buildCompanyTenure: RowBuilder = () => {
  const map: Record<string, { company: string; roles_held: number; total_months: number }> = {};
  for (const exp of careerData) {
    if (!map[exp.company]) {
      map[exp.company] = { company: exp.company, roles_held: 0, total_months: 0 };
    }
    map[exp.company].roles_held += 1;
    map[exp.company].total_months += getInclusiveMonths(exp.start_date, exp.end_date);
  }
  return Object.values(map)
    .sort((a, b) => b.total_months - a.total_months)
    .map((g) => ({
      company: g.company,
      roles_held: g.roles_held,
      total_months: g.total_months,
      total_years: Math.round((g.total_months / 12.0) * 10) / 10,
    }));
};

const buildRoleTenure: RowBuilder = () =>
  careerData.map((c) => {
    const months = getInclusiveMonths(c.start_date, c.end_date);
    const years = Math.round((months / 12.0) * 10) / 10;
    return {
      company: c.company,
      role: c.role,
      location: c.location,
      start_date: c.start_date,
      end_date: c.end_date ?? getLocalIsoDate(),
      months,
      years,
    };
  });

const buildAboutHeuristic: RowBuilder = (sqlQuery = '') => {
  const q = normalizeSql(sqlQuery);
  // Use the last FROM so subqueries (e.g. "from experience") don't truncate the select clause.
  const fromIndex = q.lastIndexOf(' from ');
  const selectClause = (fromIndex >= 0 ? q.slice(0, fromIndex) : q).replace(/^select\s+/i, '');
  const wantsDob = q.includes('*') || /\bdate_of_birth\b/i.test(selectClause);
  const wantsPhoto = q.includes('*') || /\bphoto\b/i.test(selectClause);
  const wantsGithub = q.includes('*') || /\bgithub\b/i.test(selectClause);
  const wantsLinkedin = q.includes('*') || /\blinkedin\b/i.test(selectClause);
  const derivedLocation = latestRole()?.location ?? null;

  if (q.includes('age')) {
    return aboutData.map((a: any) => {
      const row: Record<string, any> = {
        name: a.name,
        location: derivedLocation,
        contact: a.contact,
      };
      if (wantsDob) row.date_of_birth = a.date_of_birth;
      row.age = getAge(a.date_of_birth);
      if (wantsPhoto) row.photo = a.photo || '/profile.jpg';
      if (wantsGithub && a.github) row.github = a.github;
      if (wantsLinkedin && a.linkedin) row.linkedin = a.linkedin;
      return row;
    });
  }
  return aboutData.map((a: any) => ({
    name: a.name,
    location: derivedLocation,
    contact: a.contact,
    ...(wantsDob ? { date_of_birth: a.date_of_birth } : {}),
    ...(wantsPhoto ? { photo: a.photo || '/profile.jpg' } : {}),
    ...(wantsGithub && a.github ? { github: a.github } : {}),
    ...(wantsLinkedin && a.linkedin ? { linkedin: a.linkedin } : {}),
  }));
};

const FALLBACK_BUILDERS: Record<QueryPresetId, RowBuilder> = {
  about: buildAbout,
  experience: buildExperience,
  education_research: buildEducationResearch,
  unified_timeline: buildUnifiedTimeline,
};

function normalizeSql(sql: string): string {
  return sql.toLowerCase().replace(/\s+/g, ' ').trim().replace(/;$/, '');
}

const PRESET_IDS_BY_SQL = new Map<string, QueryPresetId>(
  PRESETS.map((preset) => [normalizeSql(preset.sql), preset.id])
);

function heuristicBuilder(sqlQuery: string): RowBuilder | null {
  const q = normalizeSql(sqlQuery);
  if (q.includes('union') || q.includes('timeline')) return buildUnifiedTimeline;
  if (q.includes('join')) return buildEducationResearch;
  if (q.includes('group by') || q.includes('roles_held')) return buildCompanyTenure;
  if (q.includes('about')) return buildAboutHeuristic;
  if (
    q.includes('datediff') ||
    q.includes('months') ||
    q.includes('years') ||
    q.includes('tenure') ||
    q.includes('duration')
  ) {
    return buildRoleTenure;
  }
  if (q.includes('experience') || q.includes('career')) return buildExperience;
  if (q.includes('education')) return () => [...educationData];
  if (q.includes('research') || q.includes('thesis')) return () => [...researchData];
  return null;
}

export function executeFallbackQuery(sqlQuery: string): FallbackQueryResult {
  const presetId = PRESET_IDS_BY_SQL.get(normalizeSql(sqlQuery));
  const builder =
    (presetId ? FALLBACK_BUILDERS[presetId] : undefined) ?? heuristicBuilder(sqlQuery);

  if (!builder) {
    throw new Error('Table not found. Available tables: about, experience, education, research');
  }

  const rows = builder(sqlQuery);
  const columns = rows.length > 0 ? Object.keys(rows[0]) : [];
  return { rows, columns };
}
