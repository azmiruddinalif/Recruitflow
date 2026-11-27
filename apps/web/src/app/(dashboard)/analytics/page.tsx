'use client';

import React, { useState } from 'react';
import {
  BarChart3,
  Briefcase,
  Calendar,
  Clock,
  Download,
  FileText,
  Filter,
  Loader2,
  Target,
  TrendingDown,
  TrendingUp,
  UserCheck,
  Users,
} from 'lucide-react';
import { APPLICATION_PIPELINE_STAGES } from '@recruitflow/shared';
import { useDashboardMetrics, useDetailedReports } from '@/features/analytics/use-analytics';
import { useApplicationsKanban } from '@/features/applications/use-applications';
import { useJobsList } from '@/features/jobs/use-jobs';
import { useTeamMembers } from '@/features/team/use-team';
import { useRecruitFlow } from '@/stores/recruitflow-store';
import { apiClient } from '@/lib/api-client';

export default function AnalyticsPage() {
  const { activeOrganization, pushToast } = useRecruitFlow();
  const jobsQuery = useJobsList();
  const membersQuery = useTeamMembers();

  const [range, setRange] = useState<'7d' | '30d' | '90d' | '1y' | 'custom'>('1y');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [jobId, setJobId] = useState('');
  const [department, setDepartment] = useState('');
  const [recruiterId, setRecruiterId] = useState('');
  const [isExportingCsv, setIsExportingCsv] = useState(false);

  const filterParams = {
    range,
    from: range === 'custom' ? customFrom || undefined : undefined,
    to: range === 'custom' ? customTo || undefined : undefined,
    jobId: jobId || undefined,
    department: department || undefined,
    recruiterId: recruiterId || undefined,
  };

  const metricsQuery = useDashboardMetrics(filterParams);
  const reportsQuery = useDetailedReports(filterParams);
  const applicationsQuery = useApplicationsKanban({
    jobId: jobId || undefined,
  });

  const metrics = metricsQuery.data;
  const reports = reportsQuery.data;
  const applications = applicationsQuery.data ?? [];

  const orgJobs = jobsQuery.data?.data ?? [];
  const departments: string[] = Array.from(
    new Set(orgJobs.map((j) => j.department).filter((d): d is string => Boolean(d))),
  );
  const recruiters = (membersQuery.data ?? []).filter((m) =>
    ['ORG_ADMIN', 'HIRING_MANAGER', 'RECRUITER'].includes(m.roleCode),
  );

  const evaluatedApps = applications.filter((a) => a.aiMatch !== null);
  const avgMatchScore =
    evaluatedApps.length > 0
      ? Math.round(
          evaluatedApps.reduce((acc, a) => acc + (a.aiMatch?.overallScore ?? 0), 0) /
            evaluatedApps.length,
        )
      : null;

  const isLoading = metricsQuery.isLoading || reportsQuery.isLoading;

  const handleExportCsv = async () => {
    setIsExportingCsv(true);
    try {
      const res = await apiClient.get<{ fileName: string; csv: string }>('/analytics/export/csv', {
        params: filterParams,
      });
      const csvContent = res.data.csv;
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download =
        res.data.fileName || `recruitflow-analytics-${activeOrganization.slug}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      pushToast(
        'Analytics CSV Exported',
        'Downloaded complete 9-section recruitment analytics report.',
        'success',
      );
    } catch {
      pushToast('CSV Export Failed', 'Could not export analytics report.', 'error');
    } finally {
      setIsExportingCsv(false);
    }
  };

  const handleExportPdf = () => {
    window.print();
    pushToast(
      'Executive PDF Report Ready',
      'Opened print/PDF dialog for the active analytics view.',
      'info',
    );
  };

  const funnelRows =
    reports?.recruitmentFunnel ??
    APPLICATION_PIPELINE_STAGES.map((stage) => {
      const found = metrics?.funnel.find((f) => f.status === stage.status);
      return {
        status: stage.status,
        label: stage.label,
        count: found?.count ?? 0,
        cumulativeReachedCount: found?.count ?? 0,
        percentage: found?.percentage ?? 0,
        stageToStageConversionPct: found?.percentage ?? 0,
        dropOffPct: Math.max(0, 100 - (found?.percentage ?? 0)),
      };
    });

  return (
    <div className="space-y-6 print:space-y-4">
      {/* Header & Export Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
            Recruitment Analytics & Executive Reporting
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Live database aggregations across all 9 hiring reports: volume, source, funnel, time-to-hire, job & recruiter performance, interviews, conversion, and rejection analysis.
          </p>
        </div>
        <div className="flex items-center gap-2 print:hidden">
          {isLoading && <Loader2 className="h-4 w-4 animate-spin text-indigo-600 mr-1" />}
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={isExportingCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {isExportingCsv ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
            ) : (
              <Download className="h-3.5 w-3.5 text-indigo-600" />
            )}
            Export CSV
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <FileText className="h-3.5 w-3.5" />
            Export PDF Report
          </button>
        </div>
      </div>

      {/* Multi-Dimensional Filter Bar (Date Range, Job, Department, Recruiter) */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <Filter className="h-4 w-4 text-indigo-600" />
            <span>Report Filters</span>
          </div>
          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-1">
            {(
              [
                { id: '7d', label: 'Last 7d' },
                { id: '30d', label: 'Last 30d' },
                { id: '90d', label: 'Last 90d' },
                { id: '1y', label: 'This Year' },
                { id: 'custom', label: 'Custom' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRange(opt.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  range === opt.id
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Filter by Job Requisition
            </label>
            <select
              value={jobId}
              onChange={(e) => setJobId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700"
            >
              <option value="">All Job Requisitions</option>
              {orgJobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.title} ({j.department})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Filter by Department
            </label>
            <select
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700"
            >
              <option value="">All Departments</option>
              {departments.map((dept) => (
                <option key={dept} value={dept}>
                  {dept}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Filter by Assigned Recruiter
            </label>
            <select
              value={recruiterId}
              onChange={(e) => setRecruiterId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700"
            >
              <option value="">All Recruiters</option>
              {recruiters.map((r) => (
                <option key={r.user.id} value={r.user.id}>
                  {r.user.name} ({r.roleCode})
                </option>
              ))}
            </select>
          </div>

          {range === 'custom' ? (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">From</label>
                <input
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">To</label>
                <input
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs"
                />
              </div>
            </div>
          ) : (
            <div className="flex items-end">
              <button
                type="button"
                onClick={() => {
                  setRange('1y');
                  setJobId('');
                  setDepartment('');
                  setRecruiterId('');
                  setCustomFrom('');
                  setCustomTo('');
                }}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                Reset All Filters
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Top Executive KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Avg. Time to Hire</span>
            <Clock className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-2">
            {reports ? `${reports.timeToHire?.averageDays ?? reports.averageTimeToHireDays} Days` : '—'}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Median: {reports?.timeToHire?.medianDays ?? 0}d • Range: {reports?.timeToHire?.minDays ?? 0}–{reports?.timeToHire?.maxDays ?? 0}d
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Overall Hiring Conversion</span>
            <TrendingUp className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-2">
            {reports?.hiringConversion ? `${reports.hiringConversion.overallHireRatePct}%` : '—'}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {reports?.hiringConversion?.hiredReached ?? 0} hired of {reports?.hiringConversion?.totalApplications ?? 0} applications
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Interview Completion & Score</span>
            <Target className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-2">
            {reports?.interviewPerformance ? `${reports.interviewPerformance.completionRatePct}%` : '—'}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Avg Scorecard: {reports?.interviewPerformance?.averageOverallRating ?? '—'}/5 ({reports?.interviewPerformance?.totalInterviews ?? 0} interviews)
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>AI Match & Talent Pool</span>
            <Users className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-2">
            {avgMatchScore !== null ? `${avgMatchScore}% Match` : `${metrics?.totalCandidates ?? 0} Candidates`}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {metrics?.totalCandidates ?? 0} candidates • {metrics?.activeJobs ?? 0} published jobs
          </p>
        </div>
      </div>

      {/* Report 3 & Report 8: Recruitment Funnel + Stage-to-Stage Hiring Conversion */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-indigo-600" />
              3. Recruitment Funnel & Stage Conversion
            </h2>
            <span className="text-xs text-slate-500">
              {reports?.hiringConversion?.totalApplications ?? 0} total applications
            </span>
          </div>
          <div className="space-y-3">
            {funnelRows.map((stage) => (
              <div key={stage.status} className="space-y-1">
                <div className="flex justify-between text-xs font-medium text-slate-700">
                  <span>{stage.label}</span>
                  <span>
                    {stage.count} active • {stage.percentage}% share •{' '}
                    <span className="text-indigo-600 font-semibold">
                      {stage.stageToStageConversionPct}% stage conv.
                    </span>
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-indigo-600 transition-all"
                    style={{ width: `${Math.max(stage.percentage, stage.count > 0 ? 8 : 0)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Report 8 & Report 4: Hiring Conversion Ratios + Time to Hire by Department */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-indigo-600" />
            4 & 8. Stage-to-Stage Hiring Conversion & Time to Hire
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
              <p className="text-[11px] text-slate-500">App → Shortlist</p>
              <p className="text-lg font-bold text-slate-900 mt-1">
                {reports?.hiringConversion?.applicationToShortlistPct ?? 0}%
              </p>
            </div>
            <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
              <p className="text-[11px] text-slate-500">Shortlist → Interview</p>
              <p className="text-lg font-bold text-slate-900 mt-1">
                {reports?.hiringConversion?.shortlistToInterviewPct ?? 0}%
              </p>
            </div>
            <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
              <p className="text-[11px] text-slate-500">Interview → Offer</p>
              <p className="text-lg font-bold text-slate-900 mt-1">
                {reports?.hiringConversion?.interviewToOfferPct ?? 0}%
              </p>
            </div>
            <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
              <p className="text-[11px] text-slate-500">Offer → Hire</p>
              <p className="text-lg font-bold text-emerald-600 mt-1">
                {reports?.hiringConversion?.offerToHirePct ?? 0}%
              </p>
            </div>
          </div>

          <div className="pt-2">
            <h3 className="text-xs font-semibold text-slate-700 mb-2">
              Time to Hire by Department (Days)
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-1.5 font-semibold">Department</th>
                    <th className="py-1.5 font-semibold">Hires Closed</th>
                    <th className="py-1.5 font-semibold">Avg. Days to Hire</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(reports?.timeToHire?.byDepartment ?? []).map((d) => (
                    <tr key={d.department}>
                      <td className="py-2 font-medium text-slate-900">{d.department}</td>
                      <td className="py-2 text-slate-700">{d.hiresCount}</td>
                      <td className="py-2 font-semibold text-indigo-600">{d.averageDays} days</td>
                    </tr>
                  ))}
                  {(reports?.timeToHire?.byDepartment ?? []).length === 0 && (
                    <tr>
                      <td colSpan={3} className="py-4 text-center text-slate-400">
                        No completed hires in the selected filter window.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {/* Report 1 & Report 2: Application Volume Trend & Candidate Source Effectiveness */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <Calendar className="h-4 w-4 text-indigo-600" />
            1. Application Volume & Pipeline Velocity Trend
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 font-semibold">Period</th>
                  <th className="py-2 font-semibold">Applications</th>
                  <th className="py-2 font-semibold">Interviewed</th>
                  <th className="py-2 font-semibold">Offers</th>
                  <th className="py-2 font-semibold">Hired</th>
                  <th className="py-2 font-semibold">Rejected</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(reports?.applicationVolume ?? []).map((row) => (
                  <tr key={row.period}>
                    <td className="py-2.5 font-medium text-slate-900">{row.period}</td>
                    <td className="py-2.5 text-slate-700 font-semibold">{row.applications}</td>
                    <td className="py-2.5 text-slate-700">{row.interviews}</td>
                    <td className="py-2.5 text-indigo-600 font-medium">{row.offers}</td>
                    <td className="py-2.5 text-emerald-600 font-semibold">{row.hired}</td>
                    <td className="py-2.5 text-rose-600">{row.rejected}</td>
                  </tr>
                ))}
                {(reports?.applicationVolume ?? []).length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-slate-400">
                      No application volume recorded in this period.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <h2 className="text-base font-semibold text-slate-900">
            2. Candidate Source Effectiveness & Conversion
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 font-semibold">Source Channel</th>
                  <th className="py-2 font-semibold">Apps</th>
                  <th className="py-2 font-semibold">Shortlisted</th>
                  <th className="py-2 font-semibold">Hired</th>
                  <th className="py-2 font-semibold">Share</th>
                  <th className="py-2 font-semibold">Hire Conv.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(reports?.candidateSource ?? []).map((item) => (
                  <tr key={item.source}>
                    <td className="py-2.5 font-medium text-slate-900">
                      {item.source.replace(/_/g, ' ')}
                    </td>
                    <td className="py-2.5 text-slate-700">{item.applications}</td>
                    <td className="py-2.5 text-slate-700">{item.shortlisted}</td>
                    <td className="py-2.5 text-emerald-600 font-semibold">{item.hired}</td>
                    <td className="py-2.5 text-slate-600">{item.sharePct}%</td>
                    <td className="py-2.5 text-indigo-600 font-semibold">
                      {item.hireConversionPct}%
                    </td>
                  </tr>
                ))}
                {(reports?.candidateSource ?? []).length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-slate-400">
                      No candidate source records found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Report 5 & Report 6: Job Performance & Recruiter Performance */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <Briefcase className="h-4 w-4 text-indigo-600" />
            5. Job Requisition Performance
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 font-semibold">Job Title</th>
                  <th className="py-2 font-semibold">Dept</th>
                  <th className="py-2 font-semibold">Open Days</th>
                  <th className="py-2 font-semibold">Apps</th>
                  <th className="py-2 font-semibold">Hired</th>
                  <th className="py-2 font-semibold">Fill Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(reports?.jobPerformance ?? []).map((job) => (
                  <tr key={job.jobId}>
                    <td className="py-2.5 font-medium text-slate-900">{job.title}</td>
                    <td className="py-2.5 text-slate-600">{job.department}</td>
                    <td className="py-2.5 text-slate-600">{job.openDays}d</td>
                    <td className="py-2.5 text-slate-700 font-semibold">{job.applicationsCount}</td>
                    <td className="py-2.5 text-emerald-600 font-semibold">
                      {job.hiredCount}/{job.openingsCount}
                    </td>
                    <td className="py-2.5 text-indigo-600 font-semibold">{job.fillRatePct}%</td>
                  </tr>
                ))}
                {(reports?.jobPerformance ?? []).length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-slate-400">
                      No jobs match the active filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <UserCheck className="h-4 w-4 text-indigo-600" />
            6. Recruiter Performance & Velocity
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 font-semibold">Recruiter</th>
                  <th className="py-2 font-semibold">Managed</th>
                  <th className="py-2 font-semibold">Interviews</th>
                  <th className="py-2 font-semibold">Offers</th>
                  <th className="py-2 font-semibold">Hires</th>
                  <th className="py-2 font-semibold">Avg. TTH</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(reports?.recruiterPerformance ?? []).map((rec) => (
                  <tr key={rec.recruiterId}>
                    <td className="py-2.5 font-medium text-slate-900">{rec.recruiterName}</td>
                    <td className="py-2.5 text-slate-700">{rec.applicationsManaged}</td>
                    <td className="py-2.5 text-slate-700">{rec.interviewsScheduled}</td>
                    <td className="py-2.5 text-indigo-600 font-medium">{rec.offersExtended}</td>
                    <td className="py-2.5 text-emerald-600 font-semibold">{rec.hiresClosed}</td>
                    <td className="py-2.5 text-slate-600">
                      {rec.avgTimeToHireDays !== null ? `${rec.avgTimeToHireDays}d` : '—'}
                    </td>
                  </tr>
                ))}
                {(reports?.recruiterPerformance ?? []).length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-slate-400">
                      No recruiter activity found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Report 7 & Report 9: Interview Scorecard Performance & Rejection Analysis */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <h2 className="text-base font-semibold text-slate-900">
            7. Interview Execution & Scorecard Recommendations
          </h2>
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
              <p className="text-[11px] text-slate-500">Scheduled / Rescheduled</p>
              <p className="text-lg font-bold text-slate-900 mt-1">
                {(reports?.interviewPerformance?.scheduledCount ?? 0) +
                  (reports?.interviewPerformance?.rescheduledCount ?? 0)}
              </p>
            </div>
            <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
              <p className="text-[11px] text-slate-500">Completed</p>
              <p className="text-lg font-bold text-emerald-600 mt-1">
                {reports?.interviewPerformance?.completedCount ?? 0}
              </p>
            </div>
            <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
              <p className="text-[11px] text-slate-500">Canceled / No-Show</p>
              <p className="text-lg font-bold text-rose-600 mt-1">
                {(reports?.interviewPerformance?.canceledCount ?? 0) +
                  (reports?.interviewPerformance?.noShowCount ?? 0)}
              </p>
            </div>
          </div>

          <div className="space-y-2 pt-1">
            <p className="text-xs font-semibold text-slate-700">
              Scorecard Hiring Recommendations ({reports?.interviewPerformance?.feedbackCount ?? 0} submitted)
            </p>
            {(reports?.interviewPerformance?.recommendations ?? []).map((rec) => (
              <div key={rec.recommendation} className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700">
                  {rec.recommendation.replace(/_/g, ' ')}
                </span>
                <span className="text-indigo-600 font-semibold">
                  {rec.count} ({rec.percentage}%)
                </span>
              </div>
            ))}
            {(reports?.interviewPerformance?.recommendations ?? []).length === 0 && (
              <p className="text-xs text-slate-400">No interview scorecards submitted in this window.</p>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <TrendingDown className="h-4 w-4 text-rose-600" />
              9. Rejection Analysis & Attrition Reasons
            </h2>
            <span className="text-xs font-semibold text-rose-600">
              {reports?.rejectionAnalysis?.totalRejected ?? 0} rejected (
              {reports?.rejectionAnalysis?.overallRejectionRatePct ?? 0}%)
            </span>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-700">Top Rejection Reasons</p>
            {(reports?.rejectionAnalysis?.byReason ?? []).map((item) => (
              <div key={item.reason} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="font-medium text-slate-800">{item.reason}</span>
                  <span className="text-slate-600">
                    {item.count} ({item.percentage}%)
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-rose-500"
                    style={{ width: `${Math.max(item.percentage, 8)}%` }}
                  />
                </div>
              </div>
            ))}
            {(reports?.rejectionAnalysis?.byReason ?? []).length === 0 && (
              <p className="text-xs text-slate-400">No rejected applications in this filter window.</p>
            )}
          </div>

          <div className="pt-2">
            <p className="text-xs font-semibold text-slate-700 mb-1.5">
              Rejection Rate by Department
            </p>
            <div className="grid grid-cols-2 gap-2">
              {(reports?.rejectionAnalysis?.byDepartment ?? []).map((d) => (
                <div
                  key={d.department}
                  className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
                >
                  <span className="font-medium text-slate-700 truncate">{d.department}</span>
                  <span className="font-semibold text-rose-600">
                    {d.rejectionRatePct}% ({d.rejectedCount}/{d.totalApplications})
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
